import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

// Load actual TSX children of the existing SSR/VM tests using the caller's React runtime.
export function loadEditorComponent(name, modules = {}) {
  const source = new URL('../../components/editors/' + name + '.tsx', import.meta.url);
  const filename = fileURLToPath(source);
  const { outputText } = ts.transpileModule(fs.readFileSync(source, 'utf8'), {
    fileName: filename,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const requireFromSource = createRequire(source);
  const resolve = id => Object.hasOwn(modules, id) ? modules[id] : requireFromSource(id);
  const componentModule = { exports: {} };
  const run = new vm.Script('(function(exports, require, module){' + outputText + '\n})', { filename }).runInThisContext();
  run(componentModule.exports, resolve, componentModule);
  return componentModule.exports;
}
