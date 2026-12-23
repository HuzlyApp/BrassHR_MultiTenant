import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// Source evidence, not a substitute for authenticated runtime or authorization tests.
const root = process.cwd();
const modules = new Map();
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : /\.[cm]?[jt]sx?$/.test(file) && !/\.test\./.test(file) ? [file] : [];
  });
}
const relative = file => path.relative(root, file).replaceAll("\\", "/");
function resolveImport(file, specifier) {
  const base = specifier.startsWith("@/") ? path.join(root, specifier.slice(2))
    : specifier.startsWith(".") ? path.resolve(path.dirname(file), specifier) : null;
  if (!base) return null;
  return [base, ...[".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx"].map(ext => base + ext)]
    .find(candidate => fs.existsSync(candidate) && fs.statSync(candidate).isFile()) ?? null;
}
function readModule(file) {
  if (modules.has(file)) return modules.get(file);
  const source = fs.readFileSync(file, "utf8");
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const imports = [], calls = [];
  const result = { imports, calls };
  modules.set(file, result);
  function visit(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      const dependency = resolveImport(file, node.moduleSpecifier.text);
      if (dependency) imports.push(dependency);
    }
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText(tree);
      if (/fetch|useQuery|useInfiniteQuery|\.from$|\.rpc$|Session|Tenant|\.select$|\.limit$|\.range$/.test(name)) {
        calls.push({ line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1,
          name, expression: node.getText(tree).replace(/\s+/g, " ").slice(0, 220) });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return result;
}
function closure(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const dependency of readModule(file).imports) closure(dependency, seen);
  return seen;
}
const routes = walk(path.join(root, "app")).filter(file => /[\\/](page|route)\.tsx?$/.test(file));
const evidence = routes.map(file => {
  const dependencies = closure(file);
  if (/[\\/]page\.tsx?$/.test(file)) {
    let dir = path.dirname(file);
    while (dir.startsWith(path.join(root, "app"))) {
      for (const ext of [".tsx", ".ts"]) {
        const layout = path.join(dir, "layout" + ext);
        if (fs.existsSync(layout)) for (const dependency of closure(layout)) dependencies.add(dependency);
      }
      dir = path.dirname(dir);
    }
  }
  const name = relative(file);
  return {
    file: name, kind: /\/route\.tsx?$/.test(name) ? "handler" : "page",
    route: "/" + name.replace(/^app\//, "").replace(/(^|\/)(page|route)\.tsx?$/, "").split("/").filter(part => !/^\(.+\)$/.test(part)).join("/"),
    review: "Source dependency evidence collected; runtime disposition recorded separately",
    modules: [...dependencies].filter(dependency => readModule(dependency).calls.length).map(relative),
  };
});
const outputFile = process.argv[2] ?? "docs/performance-audit/current-route-source-evidence.json";
fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, JSON.stringify({ routes: evidence,
  modules: Object.fromEntries([...modules].map(([file, module]) => [relative(file), module.calls]).filter(([, calls]) => calls.length)) }, null, 2));
console.log(JSON.stringify({ pages: evidence.filter(route => route.kind === "page").length,
  handlers: evidence.filter(route => route.kind === "handler").length,
  modules: modules.size, note: "Heuristic evidence only; no automatic performance certification" }));
