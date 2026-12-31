'use strict';

const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, 'src');
const HOOK_NAME_RE = /^use[A-Z0-9]/;

function walkTsx(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTsx(full, out);
    else if (entry.isFile() && entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

function getCalleeName(node) {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return '';
}

function isComponentOrHookName(name) {
  if (!name) return false;
  return /^[A-Z]/.test(name) || HOOK_NAME_RE.test(name);
}

function getFunctionName(fnNode) {
  if (ts.isFunctionDeclaration(fnNode) && fnNode.name) return fnNode.name.text;
  if ((ts.isArrowFunction(fnNode) || ts.isFunctionExpression(fnNode)) && ts.isVariableDeclaration(fnNode.parent) && ts.isIdentifier(fnNode.parent.name)) {
    return fnNode.parent.name.text;
  }
  if (ts.isFunctionExpression(fnNode) && fnNode.name) return fnNode.name.text;
  return '';
}

function containsReturn(stmt) {
  let found = false;
  function visit(n) {
    if (found) return;
    if (ts.isReturnStatement(n)) {
      found = true;
      return;
    }
    if (ts.isFunctionLike(n)) return;
    ts.forEachChild(n, visit);
  }
  visit(stmt);
  return found;
}

function scanFile(filePath) {
  const code = fs.readFileSync(filePath, 'utf8');
  const sf = ts.createSourceFile(filePath, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
  const violations = [];

  function report(node, msg) {
    const { line, character } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    violations.push(`${rel}:${line + 1}:${character + 1} - ${msg}`);
  }

  function scanBody(fnNode, fnName, isHookScope) {
    const body = fnNode.body;
    if (!body || !ts.isBlock(body)) return;
    let seenEarlyReturn = false;

    function visitNode(node, forbiddenReason) {
      if (ts.isFunctionLike(node) && node !== fnNode) {
        const innerName = getFunctionName(node);
        if (isComponentOrHookName(innerName)) {
          scanBody(node, innerName, true);
        } else {
          visitNestedDisallowed(node, `nested function '${innerName || 'anonymous'}'`);
        }
        return;
      }

      if (ts.isCallExpression(node)) {
        const callee = getCalleeName(node.expression);
        if (HOOK_NAME_RE.test(callee)) {
          if (!isHookScope) {
            report(node, `Hook '${callee}' called outside React component or custom hook ('${fnName || 'anonymous'}')`);
          } else if (forbiddenReason) {
            report(node, `Hook '${callee}' called inside ${forbiddenReason} in '${fnName}'`);
          } else if (seenEarlyReturn) {
            report(node, `Hook '${callee}' called after a previous return statement in '${fnName}'`);
          }
        }
      }

      let nextReason = forbiddenReason;
      if (ts.isIfStatement(node)) {
        visitNode(node.expression, forbiddenReason);
        visitNode(node.thenStatement, forbiddenReason || 'if branch');
        if (node.elseStatement) visitNode(node.elseStatement, forbiddenReason || 'else branch');
        return;
      }
      if (ts.isConditionalExpression(node)) {
        visitNode(node.condition, forbiddenReason);
        visitNode(node.whenTrue, forbiddenReason || 'ternary branch');
        visitNode(node.whenFalse, forbiddenReason || 'ternary branch');
        return;
      }
      if (ts.isBinaryExpression(node) && (
        node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
      )) {
        visitNode(node.left, forbiddenReason);
        visitNode(node.right, forbiddenReason || 'short-circuit expression');
        return;
      }
      if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) {
        nextReason = forbiddenReason || 'loop';
      } else if (ts.isSwitchStatement(node)) {
        nextReason = forbiddenReason || 'switch statement';
      } else if (ts.isTryStatement(node)) {
        nextReason = forbiddenReason || 'try/catch block';
      }

      ts.forEachChild(node, (child) => visitNode(child, nextReason));
    }

    function visitNestedDisallowed(fnInner, reason) {
      if (!fnInner.body) return;
      function walk(n) {
        if (ts.isFunctionLike(n) && n !== fnInner) {
          const innerName = getFunctionName(n);
          if (isComponentOrHookName(innerName)) {
            scanBody(n, innerName, true);
          } else {
            visitNestedDisallowed(n, `nested function '${innerName || 'anonymous'}'`);
          }
          return;
        }
        if (ts.isCallExpression(n)) {
          const callee = getCalleeName(n.expression);
          if (HOOK_NAME_RE.test(callee)) {
            report(n, `Hook '${callee}' called inside ${reason}`);
          }
        }
        ts.forEachChild(n, walk);
      }
      walk(fnInner.body);
    }

    for (const stmt of body.statements) {
      visitNode(stmt, null);
      if (containsReturn(stmt)) {
        seenEarlyReturn = true;
      }
    }
  }

  function walkTop(node) {
    if (ts.isFunctionDeclaration(node)) {
      const name = getFunctionName(node);
      if (isComponentOrHookName(name)) {
        scanBody(node, name, true);
        return;
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
      const name = ts.isIdentifier(node.name) ? node.name.text : '';
      if (isComponentOrHookName(name)) {
        scanBody(node.initializer, name, true);
        return;
      }
    }
    if (ts.isExportAssignment(node) && node.expression && (ts.isArrowFunction(node.expression) || ts.isFunctionExpression(node.expression))) {
      scanBody(node.expression, 'default', true);
      return;
    }
    ts.forEachChild(node, walkTop);
  }

  walkTop(sf);
  return violations;
}

const files = walkTsx(SRC_DIR);
let allViolations = [];
for (const file of files) {
  allViolations = allViolations.concat(scanFile(file));
}

if (allViolations.length > 0) {
  console.error(`React Rules-of-Hooks check FAILED (${allViolations.length} issue(s)):`);
  for (const v of allViolations) console.error('  ' + v);
  process.exit(1);
}

console.log(`React Rules-of-Hooks check PASSED (${files.length} .tsx files scanned, 0 violations)`);
