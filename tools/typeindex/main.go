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
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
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
	Kind      string `json:"kind,omitempty"`
	Methods   int    `json:"methods,omitempty"`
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
	ScanMs   int64    `json:"scanMs"`
	Scanned  int      `json:"scanned"`
	Loaded   int      `json:"loaded"`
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

var trimmedModulePath string

// With -trimpath (GOFLAGS on dev-vm) export data names a file "<module path>/<dir>/<file>", not its absolute path.
func absoluteFilename(root, filename string) (string, bool) {
	if filepath.IsAbs(filename) {
		return filename, true
	}
	rel, ok := strings.CutPrefix(filepath.ToSlash(filename), trimmedModulePath+"/")
	if trimmedModulePath == "" || !ok {
		return "", false
	}
	return filepath.Join(root, filepath.FromSlash(rel)), true
}

func relInRoot(root string, position token.Position) (string, bool) {
	if !position.IsValid() || position.Filename == "" {
		return "", false
	}
	filename, ok := absoluteFilename(root, position.Filename)
	if !ok {
		return "", false
	}
	rel, err := filepath.Rel(root, filename)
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
			Iface: face.Obj().Name(), IfaceFile: faceFile, IfaceLine: fset.Position(wantedMethod.Pos()).Line, Methods: methods.NumMethods(),
		})
	}
	return found
}

func main() {
	root, _ := os.Getwd()
	trimmedModulePath = modulePathOf(root)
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
	if len(wanted) > 0 {
		scanStarted := time.Now()
		cross := crossImpls(root, wanted, targets, exports, interfaceRefsIn(root, wanted, all))
		for _, found := range cross.impls {
			key := fmt.Sprintf("%s:%d>%s:%d", found.File, found.Line, found.IfaceFile, found.IfaceLine)
			if found.Kind == "type" {
				key = "type:" + key
			}
			if seenImpl[key] {
				continue
			}
			seenImpl[key] = true
			if found.Kind != "type" {
				viaInterface[fmt.Sprintf("%s:%d", found.IfaceFile, found.IfaceLine)] = true
			}
			out.Impls = append(out.Impls, found)
		}
		out.Errors = append(out.Errors, cross.errors...)
		out.ScanMs = time.Since(scanStarted).Milliseconds()
		out.Scanned = cross.scanned
		out.Loaded = cross.loaded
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
				if relDef, inRoot := relInRoot(root, def); inRoot {
					one.DefFile = relDef
					one.DefLine = def.Line
				}
				out.Uses = append(out.Uses, one)
			}
		}
	}
	out.CheckMs = time.Since(checkStarted).Milliseconds()
	json.NewEncoder(os.Stdout).Encode(out)
}

type ifaceShape struct {
	methods []string
	embeds  bool
}

type dirShape struct {
	receivers  map[string]map[string]bool
	interfaces []ifaceShape
}

const maxCandidatePackages = 400

var skippedDirs = map[string]bool{"vendor": true, "testdata": true, "node_modules": true}

func modulePathOf(root string) string {
	raw, err := os.ReadFile(filepath.Join(root, "go.mod"))
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(raw), "\n") {
		fields := strings.Fields(line)
		if len(fields) >= 2 && fields[0] == "module" {
			return strings.Trim(fields[1], `"`)
		}
	}
	return ""
}

func receiverBase(expr ast.Expr) string {
	for {
		switch typed := expr.(type) {
		case *ast.StarExpr:
			expr = typed.X
		case *ast.IndexExpr:
			expr = typed.X
		case *ast.IndexListExpr:
			expr = typed.X
		case *ast.ParenExpr:
			expr = typed.X
		case *ast.Ident:
			return typed.Name
		default:
			return ""
		}
	}
}

func shapeOf(file *ast.File, into *dirShape) {
	for _, decl := range file.Decls {
		switch typed := decl.(type) {
		case *ast.FuncDecl:
			if typed.Recv == nil || len(typed.Recv.List) == 0 {
				continue
			}
			base := receiverBase(typed.Recv.List[0].Type)
			if base == "" {
				continue
			}
			if into.receivers[base] == nil {
				into.receivers[base] = map[string]bool{}
			}
			into.receivers[base][typed.Name.Name] = true
		case *ast.GenDecl:
			if typed.Tok != token.TYPE {
				continue
			}
			for _, spec := range typed.Specs {
				typeSpec, ok := spec.(*ast.TypeSpec)
				if !ok || typeSpec.TypeParams != nil {
					continue
				}
				face, ok := typeSpec.Type.(*ast.InterfaceType)
				if !ok || face.Methods == nil {
					continue
				}
				shape := ifaceShape{}
				for _, field := range face.Methods.List {
					if _, isFunc := field.Type.(*ast.FuncType); isFunc && len(field.Names) > 0 {
						for _, name := range field.Names {
							shape.methods = append(shape.methods, name.Name)
						}
					} else {
						shape.embeds = true
					}
				}
				if len(shape.methods) > 0 || shape.embeds {
					into.interfaces = append(into.interfaces, shape)
				}
			}
		}
	}
}

func scanModule(root string) (map[string]*dirShape, int) {
	byDir := map[string][]string{}
	filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if entry.IsDir() {
			if path == root {
				return nil
			}
			name := entry.Name()
			if skippedDirs[name] || strings.HasPrefix(name, ".") || strings.HasPrefix(name, "_") {
				return filepath.SkipDir
			}
			if _, err := os.Stat(filepath.Join(path, "go.mod")); err == nil {
				return filepath.SkipDir
			}
			return nil
		}
		if strings.HasSuffix(path, ".go") && !strings.HasSuffix(path, "_test.go") {
			byDir[filepath.Dir(path)] = append(byDir[filepath.Dir(path)], path)
		}
		return nil
	})
	type job struct {
		dir  string
		file string
	}
	jobs := make(chan job)
	shapes := map[string]*dirShape{}
	var lock sync.Mutex
	var group sync.WaitGroup
	count := 0
	for worker := 0; worker < runtime.NumCPU(); worker++ {
		group.Add(1)
		go func() {
			defer group.Done()
			fset := token.NewFileSet()
			for one := range jobs {
				file, _ := parser.ParseFile(fset, one.file, nil, parser.SkipObjectResolution)
				if file == nil {
					continue
				}
				local := &dirShape{receivers: map[string]map[string]bool{}}
				shapeOf(file, local)
				lock.Lock()
				shape := shapes[one.dir]
				if shape == nil {
					shape = &dirShape{receivers: map[string]map[string]bool{}}
					shapes[one.dir] = shape
				}
				for base, methods := range local.receivers {
					if shape.receivers[base] == nil {
						shape.receivers[base] = map[string]bool{}
					}
					for name := range methods {
						shape.receivers[base][name] = true
					}
				}
				shape.interfaces = append(shape.interfaces, local.interfaces...)
				lock.Unlock()
			}
		}()
	}
	for dir, files := range byDir {
		for _, file := range files {
			count++
			jobs <- job{dir: dir, file: file}
		}
	}
	close(jobs)
	group.Wait()
	return shapes, count
}

func methodNames(face *types.Interface) []string {
	names := make([]string, face.NumMethods())
	for position := range names {
		names[position] = face.Method(position).Name()
	}
	return names
}

func hasAll(have map[string]bool, want []string) bool {
	for _, name := range want {
		if !have[name] {
			return false
		}
	}
	return true
}

func methodSetNames(named *types.Named) map[string]bool {
	set := types.NewMethodSet(types.NewPointer(named))
	names := map[string]bool{}
	for position := 0; position < set.Len(); position++ {
		names[set.At(position).Obj().Name()] = true
	}
	return names
}

type interfaceRef struct {
	pkg  string
	name string
}

func interfaceRefsIn(root string, wanted map[string]bool, all []checked) []interfaceRef {
	seen := map[interfaceRef]bool{}
	refs := []interfaceRef{}
	for _, one := range all {
		for ident, object := range one.info.Uses {
			method, ok := object.(*types.Func)
			if !ok || method.Pkg() == nil {
				continue
			}
			signature, ok := method.Type().(*types.Signature)
			if !ok || signature.Recv() == nil {
				continue
			}
			named, ok := types.Unalias(signature.Recv().Type()).(*types.Named)
			if !ok {
				continue
			}
			if _, isInterface := named.Underlying().(*types.Interface); !isInterface || named.Obj().Pkg() == nil {
				continue
			}
			rel, inRoot := relInRoot(root, one.fset.Position(ident.Pos()))
			if !inRoot || !wanted[rel] {
				continue
			}
			if _, defInRoot := relInRoot(root, one.fset.Position(named.Obj().Pos())); !defInRoot {
				continue
			}
			ref := interfaceRef{pkg: named.Obj().Pkg().Path(), name: named.Obj().Name()}
			if !seen[ref] {
				seen[ref] = true
				refs = append(refs, ref)
			}
		}
	}
	return refs
}

func isMethodSetInterface(named *types.Named) (*types.Interface, bool) {
	face, ok := named.Underlying().(*types.Interface)
	return face, ok && face.NumMethods() > 0 && face.IsMethodSet()
}

func scopeTypes(pkg *types.Package) []*types.Named {
	found := []*types.Named{}
	scope := pkg.Scope()
	for _, name := range scope.Names() {
		typeName, ok := scope.Lookup(name).(*types.TypeName)
		if !ok || typeName.IsAlias() {
			continue
		}
		named, ok := typeName.Type().(*types.Named)
		if ok && named.TypeParams().Len() == 0 {
			found = append(found, named)
		}
	}
	return found
}

type crossResult struct {
	impls   []impl
	scanned int
	loaded  int
	errors  []string
}

func crossImpls(root string, wanted map[string]bool, targets []listed, exports map[string]string, refs []interfaceRef) crossResult {
	result := crossResult{}
	modulePath := modulePathOf(root)
	if modulePath == "" {
		return result
	}
	fset := token.NewFileSet()
	imp := importer.ForCompiler(fset, "gc", func(path string) (io.ReadCloser, error) {
		file, ok := exports[path]
		if !ok {
			return nil, fmt.Errorf("no export data for %s", path)
		}
		return os.Open(file)
	})
	seedFaces := []*types.Named{}
	seedConcrete := []*types.Named{}
	seenSeed := map[*types.Named]bool{}
	for _, target := range targets {
		if target.ForTest != "" || strings.Contains(target.ImportPath, " [") {
			continue
		}
		pkg, err := imp.Import(target.ImportPath)
		if err != nil {
			continue
		}
		for _, named := range scopeTypes(pkg) {
			file, inRoot := relInRoot(root, fset.Position(named.Obj().Pos()))
			if !inRoot || !wanted[file] || seenSeed[named] {
				continue
			}
			seenSeed[named] = true
			if _, isFace := named.Underlying().(*types.Interface); isFace {
				if _, ok := isMethodSetInterface(named); ok {
					seedFaces = append(seedFaces, named)
				}
			} else if len(methodSetNames(named)) > 0 {
				seedConcrete = append(seedConcrete, named)
			}
		}
	}
	for _, ref := range refs {
		pkg, err := imp.Import(ref.pkg)
		if err != nil {
			continue
		}
		typeName, ok := pkg.Scope().Lookup(ref.name).(*types.TypeName)
		if !ok {
			continue
		}
		named, ok := typeName.Type().(*types.Named)
		if !ok || seenSeed[named] {
			continue
		}
		if _, ok := isMethodSetInterface(named); ok {
			seenSeed[named] = true
			seedFaces = append(seedFaces, named)
		}
	}
	if len(seedFaces) == 0 && len(seedConcrete) == 0 {
		return result
	}
	shapes, scanned := scanModule(root)
	result.scanned = scanned
	faceNames := make([][]string, len(seedFaces))
	for position, face := range seedFaces {
		methods, _ := isMethodSetInterface(face)
		faceNames[position] = methodNames(methods)
	}
	concreteNames := make([]map[string]bool, len(seedConcrete))
	for position, concrete := range seedConcrete {
		concreteNames[position] = methodSetNames(concrete)
	}
	candidates := []string{}
	for dir, shape := range shapes {
		candidate := false
		for _, names := range faceNames {
			for _, methods := range shape.receivers {
				if hasAll(methods, names) {
					candidate = true
					break
				}
			}
			if candidate {
				break
			}
		}
		for _, names := range concreteNames {
			if candidate {
				break
			}
			for _, face := range shape.interfaces {
				if hasAll(names, face.methods) {
					candidate = true
					break
				}
			}
		}
		if candidate {
			candidates = append(candidates, dir)
		}
	}
	sort.Strings(candidates)
	if len(candidates) > maxCandidatePackages {
		result.errors = append(result.errors, fmt.Sprintf("interfaces: %d packages could hold implementations; only the first %d were searched", len(candidates), maxCandidatePackages))
		candidates = candidates[:maxCandidatePackages]
	}
	importPathOf := func(dir string) string {
		rel, _ := filepath.Rel(root, dir)
		if rel == "." {
			return modulePath
		}
		return modulePath + "/" + filepath.ToSlash(rel)
	}
	missing := []string{}
	for _, dir := range candidates {
		if _, ok := exports[importPathOf(dir)]; !ok {
			rel, _ := filepath.Rel(root, dir)
			missing = append(missing, "./"+filepath.ToSlash(rel))
		}
	}
	if len(missing) > 0 {
		deps, err := goList(append([]string{"-export", "-deps"}, missing...)...)
		if err != nil {
			result.errors = append(result.errors, "go list (interfaces): "+err.Error())
		}
		for _, dep := range deps {
			if _, known := exports[dep.ImportPath]; !known && dep.Export != "" && dep.ForTest == "" && !strings.Contains(dep.ImportPath, " [") {
				exports[dep.ImportPath] = dep.Export
			}
		}
	}
	seen := map[string]bool{}
	emit := func(concrete, face *types.Named) {
		methods, ok := isMethodSetInterface(face)
		if !ok || types.Identical(concrete, face) {
			return
		}
		if !types.Implements(concrete, methods) && !types.Implements(types.NewPointer(concrete), methods) {
			return
		}
		file, inRoot := relInRoot(root, fset.Position(concrete.Obj().Pos()))
		faceFile, faceInRoot := relInRoot(root, fset.Position(face.Obj().Pos()))
		if !inRoot || !faceInRoot {
			return
		}
		one := impl{
			File: file, Line: fset.Position(concrete.Obj().Pos()).Line, Name: concrete.Obj().Name(), Recv: concrete.Obj().Name(),
			Iface: face.Obj().Name(), IfaceFile: faceFile, IfaceLine: fset.Position(face.Obj().Pos()).Line, Kind: "type", Methods: methods.NumMethods(),
		}
		key := fmt.Sprintf("type:%s:%d>%s:%d", one.File, one.Line, one.IfaceFile, one.IfaceLine)
		if seen[key] {
			return
		}
		seen[key] = true
		result.impls = append(result.impls, one)
		result.impls = append(result.impls, implsOf(root, fset, nil, concrete, face)...)
	}
	for _, dir := range candidates {
		pkg, err := imp.Import(importPathOf(dir))
		if err != nil {
			continue
		}
		result.loaded++
		for _, named := range scopeTypes(pkg) {
			if _, isFace := named.Underlying().(*types.Interface); isFace {
				for _, concrete := range seedConcrete {
					emit(concrete, named)
				}
				continue
			}
			for _, face := range seedFaces {
				emit(named, face)
			}
		}
	}
	return result
}
