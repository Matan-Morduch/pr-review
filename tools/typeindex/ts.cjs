'use strict'
const fs = require('fs')
const path = require('path')

const TS_FILE = /\.(ts|tsx|mts|cts)$/

const slash = (file) => file.split(path.sep).join('/')

const nearestConfig = (root, file) => {
  let dir = path.dirname(path.join(root, file))
  while (dir.startsWith(root)) {
    const config = path.join(dir, 'tsconfig.json')
    if (fs.existsSync(config)) return config
    if (dir === root) break
    dir = path.dirname(dir)
  }
  return null
}

const typescriptGroups = (root, files) => {
  const groups = new Map()
  for (const file of files) {
    const config = nearestConfig(root, file) || ''
    groups.set(config, [...(groups.get(config) || []), file])
  }
  return groups
}

const parseConfig = (ts, configPath, wanted) => {
  const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} }
  const parsed = ts.getParsedCommandLineOfConfigFile(configPath, {}, host)
  if (!parsed) return null
  const covers = (config) => wanted.every((file) => config.fileNames.some((name) => path.resolve(name) === file))
  if (covers(parsed) || !parsed.projectReferences) return parsed
  for (const reference of parsed.projectReferences) {
    const referencePath = ts.resolveProjectReferencePath(reference)
    const child = fs.existsSync(referencePath) ? ts.getParsedCommandLineOfConfigFile(referencePath, {}, host) : null
    if (child && covers(child)) return child
  }
  return parsed
}

const isLocal = (ts, declaration) => {
  if (ts.isTypeParameterDeclaration(declaration)) return true
  if (ts.isParameter(declaration)) return !ts.isParameterPropertyDeclaration(declaration, declaration.parent)
  if (ts.isVariableDeclaration(declaration)) {
    const statement = declaration.parent && declaration.parent.parent
    if (!statement || !ts.isVariableStatement(statement) || !(ts.isSourceFile(statement.parent) || ts.isModuleBlock(statement.parent))) return true
  }
  for (let node = declaration.parent; node && !ts.isSourceFile(node); node = node.parent) {
    if (ts.isFunctionLike(node)) return true
    if (ts.isCatchClause(node) || ts.isClassStaticBlockDeclaration(node)) return true
  }
  return false
}

const containerName = (ts, node) => {
  for (let parent = node.parent; parent && !ts.isSourceFile(parent); parent = parent.parent) {
    if ((ts.isClassLike(parent) || ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent) || ts.isEnumDeclaration(parent)) && parent.name) return parent.name.text
    if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) return parent.name.text
    if (ts.isClassLike(parent)) return undefined
  }
  return undefined
}

const kindOf = (ts, declaration) => {
  const k = ts.SyntaxKind
  switch (declaration.kind) {
    case k.FunctionDeclaration:
      return 'func'
    case k.VariableDeclaration: {
      const init = declaration.initializer
      return init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) ? 'func' : 'const'
    }
    case k.BindingElement:
    case k.ExportAssignment:
      return 'const'
    case k.ClassDeclaration:
    case k.ClassExpression:
    case k.InterfaceDeclaration:
    case k.TypeAliasDeclaration:
    case k.EnumDeclaration:
    case k.ModuleDeclaration:
      return 'type'
    case k.MethodDeclaration:
    case k.MethodSignature:
    case k.GetAccessor:
    case k.SetAccessor:
      return 'method'
    case k.PropertyDeclaration:
    case k.PropertySignature:
    case k.PropertyAssignment:
    case k.ShorthandPropertyAssignment:
    case k.EnumMember:
    case k.Parameter:
      return 'field'
    default:
      return null
  }
}

const isImport = (ts, node) => ts.isImportSpecifier(node) || ts.isImportClause(node) || ts.isNamespaceImport(node) || ts.isExportSpecifier(node) || ts.isImportEqualsDeclaration(node)

const declaresName = (ts, node) => {
  const parent = node.parent
  if (!parent || isImport(ts, parent)) return false
  return ts.isDeclaration(parent) && ts.getNameOfDeclaration(parent) === node
}

const indexProgram = (ts, root, program, changed, deadline) => {
  const checker = program.getTypeChecker()
  const uses = []
  const impls = []
  const changedSet = new Set(changed)
  const relative = (sourceFile) => {
    if (program.isSourceFileDefaultLibrary(sourceFile) || program.isSourceFileFromExternalLibrary(sourceFile)) return null
    const rel = slash(path.relative(root, sourceFile.fileName))
    return rel.startsWith('..') || path.isAbsolute(rel) || rel.split('/').includes('node_modules') ? null : rel
  }
  const placeOf = (declaration) => {
    const sourceFile = declaration.getSourceFile()
    const file = relative(sourceFile)
    if (!file) return null
    const name = ts.getNameOfDeclaration(declaration) || declaration
    return { file, line: sourceFile.getLineAndCharacterOfPosition(name.getStart(sourceFile)).line + 1 }
  }
  const resolve = (symbol) => {
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) {
      try {
        symbol = checker.getAliasedSymbol(symbol)
      } catch {
        return null
      }
    }
    return symbol
  }
  const declarationOf = (symbol) => {
    const all = (symbol && symbol.declarations) || []
    return all.find((declaration) => !isLocal(ts, declaration) && kindOf(ts, declaration) && placeOf(declaration)) || null
  }
  const symbolOf = (node) => {
    const parent = node.parent
    if (parent && ts.isShorthandPropertyAssignment(parent) && parent.name === node) return checker.getShorthandAssignmentValueSymbol(parent)
    if (parent && ts.isJsxAttribute(parent) && parent.name === node) {
      const props = checker.getContextualType(parent.parent)
      return (props && checker.getPropertyOfType(props, node.text)) || null
    }
    if (declaresName(ts, node)) return null
    if (parent && (ts.isJsxOpeningLikeElement(parent) || ts.isJsxClosingElement(parent)) && parent.tagName === node && /^[a-z]/.test(node.text)) return null
    return checker.getSymbolAtLocation(node)
  }
  const useOf = (node, sourceFile, file) => {
    const symbol = symbolOf(node)
    if (!symbol) return null
    const declaration = declarationOf(resolve(symbol))
    if (!declaration) return null
    const place = placeOf(declaration)
    const at = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
    const kind = kindOf(ts, declaration)
    const use = { file, line: at.line + 1, col: at.character + 1, name: node.text, kind }
    if (kind === 'method') {
      const recv = containerName(ts, declaration)
      if (recv) use.recv = recv
    }
    use.defFile = place.file
    use.defLine = place.line
    return use
  }
  const walk = (node, visit) => {
    visit(node)
    ts.forEachChild(node, (child) => walk(child, visit))
  }
  const changedFiles = program.getRootFileNames().map((name) => program.getSourceFile(name)).filter((sourceFile) => sourceFile && changedSet.has(relative(sourceFile)))
  for (const sourceFile of changedFiles) {
    const file = relative(sourceFile)
    walk(sourceFile, (node) => {
      if (ts.isIdentifier(node)) {
        const use = useOf(node, sourceFile, file)
        if (use) uses.push(use)
      }
      if (ts.isClassLike(node) && node.heritageClauses) impls.push(...implsOf(node, file))
    })
  }
  function implsOf(cls, file) {
    const found = []
    const symbol = cls.name ? checker.getSymbolAtLocation(cls.name) : checker.getSymbolAtLocation(cls)
    if (!symbol) return found
    const classType = checker.getDeclaredTypeOfSymbol(symbol)
    const recv = cls.name ? cls.name.text : containerName(ts, cls) || 'class'
    for (const clause of cls.heritageClauses) {
      const implementing = clause.token === ts.SyntaxKind.ImplementsKeyword
      for (const expression of clause.types) {
        const wanted = checker.getTypeAtLocation(expression)
        const ifaceType = implementing ? declarationOf(resolve(checker.getSymbolAtLocation(expression.expression))) : null
        const ifaceTypePlace = ifaceType && placeOf(ifaceType)
        const classPlace = placeOf(cls)
        if (ifaceTypePlace && classPlace && classPlace.file === file) {
          found.push({ file, line: classPlace.line, name: recv, recv, iface: ifaceType.name ? ifaceType.name.text : recv, ifaceFile: ifaceTypePlace.file, ifaceLine: ifaceTypePlace.line, kind: 'type', methods: checker.getPropertiesOfType(wanted).length })
        }
        for (const property of checker.getPropertiesOfType(wanted)) {
          const ifaceDeclaration = (property.declarations || []).find((declaration) => placeOf(declaration))
          if (!ifaceDeclaration) continue
          if (!implementing && !(ts.getCombinedModifierFlags(ifaceDeclaration) & ts.ModifierFlags.Abstract)) continue
          const own = checker.getPropertyOfType(classType, property.getName())
          const ownDeclaration = own && (own.declarations || []).find((declaration) => declaration !== ifaceDeclaration && declaration.parent === cls)
          const ownPlace = ownDeclaration && placeOf(ownDeclaration)
          const ifacePlace = placeOf(ifaceDeclaration)
          if (!ownPlace || ownPlace.file !== file) continue
          found.push({ file, line: ownPlace.line, name: property.getName(), recv, iface: containerName(ts, ifaceDeclaration) || '', ifaceFile: ifacePlace.file, ifaceLine: ifacePlace.line })
        }
      }
    }
    return found
  }
  const viaInterface = new Set(impls.map((impl) => `${impl.ifaceFile}:${impl.ifaceLine}`))
  const names = new Set(impls.map((impl) => impl.name))
  if (viaInterface.size > 0) {
    const pattern = new RegExp(`\\b(${[...names].map((name) => name.replace(/[$]/g, '\\$')).join('|')})\\b`)
    for (const sourceFile of program.getSourceFiles()) {
      if (Date.now() > deadline) break
      const file = relative(sourceFile)
      if (!file || changedSet.has(file) || sourceFile.isDeclarationFile || !pattern.test(sourceFile.text)) continue
      walk(sourceFile, (node) => {
        if (!ts.isIdentifier(node) || !names.has(node.text) || !node.parent || !ts.isPropertyAccessExpression(node.parent) || node.parent.name !== node) return
        const use = useOf(node, sourceFile, file)
        if (use && viaInterface.has(`${use.defFile}:${use.defLine}`)) uses.push(use)
      })
    }
  }
  return { uses, impls }
}

const OUT_OF_TIME = 'The TypeScript index ran out of time; some changed files were not indexed.'
const DEFAULT_OPTIONS = { allowJs: false, jsx: 'react-jsx', module: 'esnext', moduleResolution: 'bundler', target: 'es2022', strict: true }

const indexTypeScript = ({ root, files, typescriptFor, deadline = Date.now() + 200000 }) => {
  root = fs.realpathSync(root)
  const wanted = files.filter((file) => TS_FILE.test(file) && fs.existsSync(path.join(root, file)))
  const uses = []
  const impls = []
  const errors = []
  const failed = []
  const programs = []
  for (const [configPath, group] of typescriptGroups(root, wanted)) {
    if (Date.now() > deadline) {
      if (!errors.includes(OUT_OF_TIME)) errors.push(OUT_OF_TIME)
      failed.push(...group)
      continue
    }
    const started = Date.now()
    const where = configPath ? slash(path.relative(root, configPath)) : 'the repository root'
    try {
      const ts = typescriptFor(configPath ? path.dirname(configPath) : root)
      const absolute = group.map((file) => path.join(root, file))
      const parsed = configPath ? parseConfig(ts, configPath, absolute) : null
      const base = parsed ? parsed.options : ts.convertCompilerOptionsFromJson(DEFAULT_OPTIONS, root).options
      const options = { ...base, noEmit: true, skipLibCheck: true, incremental: false, composite: false, declaration: false, types: [] }
      delete options.tsBuildInfoFile
      const declarations = parsed ? parsed.fileNames.filter((name) => name.endsWith('.d.ts') && !name.split(/[\\/]/).includes('node_modules')) : []
      const program = ts.createProgram({ rootNames: [...absolute, ...declarations], options })
      const result = indexProgram(ts, root, program, group, deadline)
      uses.push(...result.uses)
      impls.push(...result.impls)
      programs.push({ config: where, files: group.length, sourceFiles: program.getSourceFiles().length, ms: Date.now() - started })
    } catch (error) {
      failed.push(...group)
      errors.push(`TypeScript on ${where}: ${String((error && error.message) || error).split('\n')[0].slice(0, 300)}`)
    }
  }
  return { uses, impls, errors, failed, programs }
}

module.exports = { indexTypeScript, typescriptGroups }

if (require.main === module) {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'))
  const loaded = new Map()
  const load = (file) => {
    if (!loaded.has(file)) loaded.set(file, require(file))
    return loaded.get(file)
  }
  const typescriptFor = (dir) => {
    try {
      const own = load(require.resolve('typescript', { paths: [dir] }))
      if (typeof own.createProgram === 'function') return own
    } catch {}
    if (!input.fallback) throw new Error('no TypeScript with a compiler API in the repository')
    return load(input.fallback)
  }
  const result = indexTypeScript({ root: input.root, files: input.files, typescriptFor, deadline: Date.now() + (input.budgetMs || 200000) })
  process.stdout.write(JSON.stringify(result))
}
