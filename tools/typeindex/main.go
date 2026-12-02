package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/importer"
	"go/parser"
	"go/token"
	"go/types"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

type listed struct {
	ImportPath   string
	Dir          string
	Export       string
	GoFiles      []string
	CgoFiles     []string
	TestGoFiles  []string
	XTestGoFiles []string
	ImportMap    map[string]string
	ForTest      string
}

type use struct {
	File    string `json:"file"`
	Line    int    `json:"line"`
	Col     int    `json:"col"`
	Name    string `json:"name"`
	Kind    string `json:"kind"`
	Recv    string `json:"recv,omitempty"`
	DefFile string `json:"defFile,omitempty"`
	DefLine int    `json:"defLine,omitempty"`
}

type impl struct {
	File      string `json:"file"`
	Line      int    `json:"line"`
	Name      string `json:"name"`
	Recv      string `json:"recv"`
	Iface     string `json:"iface"`
	IfaceFile string `json:"ifaceFile"`
	IfaceLine int    `json:"ifaceLine"`
}

type checked struct {
	fset *token.FileSet
	info *types.Info
}

type output struct {
	Uses     []use    `json:"uses"`
	Impls    []impl   `json:"impls"`
	Errors   []string `json:"errors"`
	ListMs   int64    `json:"listMs"`
	CheckMs  int64    `json:"checkMs"`
	Packages int      `json:"packages"`
}

func goList(args ...string) ([]listed, error) {
	command := exec.Command("go", append([]string{"list", "-mod=readonly", "-e", "-json"}, args...)...)
	command.Stderr = io.Discard
	raw, err := command.Output()
	if err != nil && len(raw) == 0 {
		return nil, err
	}
	decoder := json.NewDecoder(strings.NewReader(string(raw)))
	var all []listed
	for decoder.More() {
		var one listed
		if err := decoder.Decode(&one); err != nil {
			return all, err
		}
		all = append(all, one)
	}
	return all, nil
}

func namedTypes(pkg *types.Package) (concrete []*types.Named, interfaces []*types.Named) {
	scope := pkg.Scope()
	for _, name := range scope.Names() {
		typeName, ok := scope.Lookup(name).(*types.TypeName)
		if !ok {
			continue
		}
		named, ok := types.Unalias(typeName.Type()).(*types.Named)
		if !ok || named.TypeParams().Len() > 0 {
			continue
		}
		if face, ok := named.Underlying().(*types.Interface); ok {
			if face.NumMethods() > 0 && face.IsMethodSet() {
				interfaces = append(interfaces, named)
			}
			continue
		}
		if named.NumMethods() > 0 {
			concrete = append(concrete, named)
		}
	}
	return concrete, interfaces
}

func relInRoot(root string, position token.Position) (string, bool) {
	if !position.IsValid() || position.Filename == "" {
		return "", false
	}
	rel, err := filepath.Rel(root, position.Filename)
	if err != nil || strings.HasPrefix(rel, "..") {
		return "", false
	}
	return rel, true
}

func implsOf(root string, fset *token.FileSet, wanted map[string]bool, concrete *types.Named, face *types.Named) []impl {
	methods := face.Underlying().(*types.Interface)
	pointer := types.NewPointer(concrete)
	if !types.Implements(concrete, methods) && !types.Implements(pointer, methods) {
		return nil
	}
	found := []impl{}
	for position := 0; position < methods.NumMethods(); position++ {
		wantedMethod := methods.Method(position)
		object, _, _ := types.LookupFieldOrMethod(pointer, true, wantedMethod.Pkg(), wantedMethod.Name())
		method, ok := object.(*types.Func)
		if !ok {
			continue
		}
		file, inRoot := relInRoot(root, fset.Position(method.Pos()))
		faceFile, faceInRoot := relInRoot(root, fset.Position(wantedMethod.Pos()))
		if !inRoot || !faceInRoot || (len(wanted) > 0 && !wanted[file]) {
			continue
		}
		found = append(found, impl{
			File: file, Line: fset.Position(method.Pos()).Line, Name: method.Name(), Recv: concrete.Obj().Name(),
			Iface: face.Obj().Name(), IfaceFile: faceFile, IfaceLine: fset.Position(wantedMethod.Pos()).Line,
		})
	}
	return found
}

func main() {
	root, _ := os.Getwd()
	dirs := []string{}
	wanted := map[string]bool{}
	afterSplit := false
	for _, argument := range os.Args[1:] {
		if argument == "--" {
			afterSplit = true
			continue
		}
		if afterSplit {
			wanted[filepath.Clean(argument)] = true
		} else {
			dirs = append(dirs, argument)
		}
	}
	out := output{Uses: []use{}, Impls: []impl{}, Errors: []string{}}
	started := time.Now()
	patterns := []string{}
	for _, dir := range dirs {
		patterns = append(patterns, "./"+strings.TrimPrefix(dir, "./"))
	}
	deps, err := goList(append([]string{"-export", "-deps", "-test"}, patterns...)...)
	if err != nil {
		out.Errors = append(out.Errors, "go list: "+err.Error())
	}
	out.ListMs = time.Since(started).Milliseconds()
	exports := map[string]string{}
	inModule := map[string]bool{}
	for _, dep := range deps {
		if dep.Dir != "" && strings.HasPrefix(dep.Dir, root) {
			inModule[dep.ImportPath] = true
		}
		if dep.Export != "" && dep.ForTest == "" && !strings.Contains(dep.ImportPath, " [") {
			exports[dep.ImportPath] = dep.Export
		}
	}
	targets, _ := goList(patterns...)
	checkStarted := time.Now()
	all := []checked{}
	seenImpl := map[string]bool{}
	viaInterface := map[string]bool{}
	checkAll := func(targets []listed, withImpls bool) {
		for _, target := range targets {
			groups := [][]string{append(append(append([]string{}, target.GoFiles...), target.CgoFiles...), target.TestGoFiles...), target.XTestGoFiles}
			for _, names := range groups {
				if len(names) == 0 {
					continue
				}
				out.Packages++
				fset := token.NewFileSet()
				var files []*ast.File
				for _, name := range names {
					file, err := parser.ParseFile(fset, filepath.Join(target.Dir, name), nil, parser.SkipObjectResolution)
					if file != nil {
						files = append(files, file)
					}
					if err != nil {
						out.Errors = append(out.Errors, err.Error())
					}
				}
				lookup := func(path string) (io.ReadCloser, error) {
					if mapped, ok := target.ImportMap[path]; ok {
						path = mapped
					}
					file, ok := exports[path]
					if !ok {
						return nil, fmt.Errorf("no export data for %s", path)
					}
					return os.Open(file)
				}
				info := &types.Info{Uses: map[*ast.Ident]types.Object{}, Selections: map[*ast.SelectorExpr]*types.Selection{}}
				config := types.Config{
					Importer: importer.ForCompiler(fset, "gc", lookup),
					Error: func(err error) {
						if len(out.Errors) < 20 {
							out.Errors = append(out.Errors, err.Error())
						}
					},
				}
				pkg, _ := config.Check(target.ImportPath, fset, files, info)
				all = append(all, checked{fset: fset, info: info})
				if pkg == nil || !withImpls {
					continue
				}
				ownConcrete, ownInterfaces := namedTypes(pkg)
				importedConcrete, importedInterfaces := []*types.Named{}, []*types.Named{}
				for _, imported := range pkg.Imports() {
					if !inModule[imported.Path()] {
						continue
					}
					concrete, interfaces := namedTypes(imported)
					importedConcrete = append(importedConcrete, concrete...)
					importedInterfaces = append(importedInterfaces, interfaces...)
				}
				record := func(concrete []*types.Named, interfaces []*types.Named) {
					for _, one := range concrete {
						for _, face := range interfaces {
							for _, found := range implsOf(root, fset, wanted, one, face) {
								key := fmt.Sprintf("%s:%d>%s:%d", found.File, found.Line, found.IfaceFile, found.IfaceLine)
								if seenImpl[key] {
									continue
								}
								seenImpl[key] = true
								viaInterface[fmt.Sprintf("%s:%d", found.IfaceFile, found.IfaceLine)] = true
								out.Impls = append(out.Impls, found)
							}
						}
					}
				}
				record(ownConcrete, append(ownInterfaces, importedInterfaces...))
				record(importedConcrete, ownInterfaces)
			}
		}
	}
	checkAll(targets, true)
	checkedDirs := map[string]bool{}
	for _, target := range targets {
		checkedDirs[target.Dir] = true
	}
	interfaceDirs := map[string]bool{}
	interfacePatterns := []string{}
	for _, found := range out.Impls {
		dir := filepath.Dir(found.IfaceFile)
		if checkedDirs[filepath.Join(root, dir)] || interfaceDirs[dir] {
			continue
		}
		interfaceDirs[dir] = true
		interfacePatterns = append(interfacePatterns, "./"+dir)
	}
	if len(interfacePatterns) > 0 {
		interfaceTargets, _ := goList(interfacePatterns...)
		checkAll(interfaceTargets, false)
	}
	for _, one := range all {
		fset, info := one.fset, one.info
		{
			for ident, object := range info.Uses {
				if object == nil || object.Pkg() == nil {
					continue
				}
				at := fset.Position(ident.Pos())
				def := fset.Position(object.Pos())
				rel, _ := filepath.Rel(root, at.Filename)
				if len(wanted) > 0 && !wanted[rel] {
					defRel, inRoot := relInRoot(root, def)
					if !inRoot || !viaInterface[fmt.Sprintf("%s:%d", defRel, def.Line)] {
						continue
					}
				}
				one := use{File: rel, Line: at.Line, Col: at.Column, Name: ident.Name}
				switch typed := object.(type) {
				case *types.Func:
					one.Kind = "func"
					if signature, ok := typed.Type().(*types.Signature); ok && signature.Recv() != nil {
						one.Kind = "method"
						receiver := signature.Recv().Type()
						if pointer, ok := receiver.(*types.Pointer); ok {
							receiver = pointer.Elem()
						}
						if named, ok := receiver.(*types.Named); ok {
							one.Recv = named.Obj().Name()
						}
					}
				case *types.TypeName:
					one.Kind = "type"
				case *types.Var:
					if !typed.IsField() {
						continue
					}
					one.Kind = "field"
				case *types.Const:
					one.Kind = "const"
				default:
					continue
				}
				if def.IsValid() && def.Filename != "" {
					if relDef, err := filepath.Rel(root, def.Filename); err == nil && !strings.HasPrefix(relDef, "..") {
						one.DefFile = relDef
						one.DefLine = def.Line
					}
				}
				out.Uses = append(out.Uses, one)
			}
		}
	}
	out.CheckMs = time.Since(checkStarted).Milliseconds()
	json.NewEncoder(os.Stdout).Encode(out)
}
