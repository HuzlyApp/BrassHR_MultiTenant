import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

// Flag query shapes for review. These heuristics do not prove authorization or a defect.
function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? files(file) : /\.[jt]sx?$/.test(file) && !/\.test\./.test(file) ? [file] : [];
  });
}
function wildcardProjection(node) {
  if (!node) return false;
  if (ts.isStringLiteralLike(node)) return node.text.trim() === "*";
  if (ts.isConditionalExpression(node)) return wildcardProjection(node.whenTrue) || wildcardProjection(node.whenFalse);
  if (ts.isParenthesizedExpression(node)) return wildcardProjection(node.expression);
  return false;
}
function hasWildcardSelect(node) {
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
    && node.expression.name.text === "select" && wildcardProjection(node.arguments[0])) return true;
  return ts.forEachChild(node, hasWildcardSelect) ?? false;
}

const evidence = [];
for (const file of [...files("app"), ...files("lib")]) {
  const source = fs.readFileSync(file, "utf8");
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "from") {
      let chain = node;
      while (chain.parent && ((ts.isPropertyAccessExpression(chain.parent) && chain.parent.expression === chain) ||
        (ts.isCallExpression(chain.parent) && chain.parent.expression === chain))) chain = chain.parent;
      const text = chain.getText(tree).replace(/\s+/g, " ");
      if (/\.(select|insert|update|delete|upsert)\(/.test(text)) evidence.push({
        file: file.replaceAll("\\", "/"), line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        table: node.arguments[0]?.getText(tree), tenantInChain: /(?:eq|in)\(["']tenant_id["']/.test(text),
        bounded: /\.(limit|range|single|maybeSingle)\(/.test(text),
        selectAll: hasWildcardSelect(chain),
        operation: /\.(insert|update|delete|upsert)\(/.test(text) ? "mutation" : "read",
        query: text.slice(0, 800),
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
}
const outputFile = process.argv[2] ?? "docs/performance-audit/current-query-shapes.json";
fs.mkdirSync(path.dirname(outputFile), { recursive: true });
fs.writeFileSync(outputFile, JSON.stringify(evidence, null, 2));
const routes = evidence.filter(row => row.file.startsWith("app/api/"));
console.log(JSON.stringify({ queries: evidence.length, routeQueries: routes.length,
  selectAll: routes.filter(row => row.selectAll).length,
  ownChainsWithoutTenantFilter: routes.filter(row => !row.tenantInChain).length,
  note: "Individual chains can inherit validated scope, be public reference data, or be assembled in later statements; review context before changing." }));
