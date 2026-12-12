import {createHash} from 'node:crypto';
import {extname} from 'node:path';
import ts from 'typescript';
import {SaxesParser} from 'saxes';
import {isMap, isScalar, isSeq, LineCounter, parseDocument} from 'yaml';

const digest = value => createHash('sha256').update(value).digest('hex');
const row = (start, end) => ({start: start + 1, end: end + 1});
const knownName = /^[@.\p{L}_$][@.\-\p{L}\p{N}_$/]*$/u;
const publicSpecifier = /^(?:(?:node|npm|jsr):)?[a-z0-9./_+@-]+$/iu;
const sourceKinds = new Map([
  ['.ts', ts.ScriptKind.TS], ['.mts', ts.ScriptKind.TS], ['.cts', ts.ScriptKind.TS], ['.tsx', ts.ScriptKind.TSX],
  ['.js', ts.ScriptKind.JS], ['.mjs', ts.ScriptKind.JS], ['.cjs', ts.ScriptKind.JS], ['.jsx', ts.ScriptKind.JSX],
]);
const simpleKinds = new Map([['.sql','sql'], ['.java','java'], ['.kt','kotlin'], ['.kts','kotlin'],
  ['.gradle','gradle'], ['.py','python'], ['.sh','shell'], ['.bash','shell']]);

function output(language, level) {
  return {language, level, symbols:[], imports:[], references:[], unknowns:[]};
}

function addSymbol(index, seen, name, kind, location, source) {
  const key = kind + ':' + name;
  const count = (seen.get(key) ?? 0) + 1;
  seen.set(key, count);
  if (count > 1) index.unknowns.push('DUPLICATE_NAME_ORDINAL_IDENTITY');
  index.symbols.push({id: count === 1 ? key : key + '#' + count, name, kind, ...location, hash: digest(source)});
}

function addImport(index, specifier, kind, line) {
  // Preserve normal module names; avoid leaking tokens/credentials from arbitrary URLs.
  if (specifier && !specifier.startsWith('/') && publicSpecifier.test(specifier)) {
    index.imports.push({specifier, kind, line});
  } else {
    index.unknowns.push('NON_LITERAL_OR_UNSAFE_MODULE_SPECIFIER');
  }
}

function reference(index, name, kind, line) {
  if (name && knownName.test(name)) index.references.push({name, kind, line});
  else index.unknowns.push('DYNAMIC_REFERENCE');
}

function syntacticName(node) {
  if (!node) return '';
  if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) {
    const lhs = syntacticName(node.expression);
    return lhs ? lhs + '.' + node.name.text : '';
  }
  if (node.kind === ts.SyntaxKind.ThisKeyword) return 'this';
  return '';
}

function tsSymbolKind(n) {
  if (ts.isFunctionDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return 'function';
  if (ts.isClassDeclaration(n) || ts.isClassExpression(n)) return 'class';
  if (ts.isInterfaceDeclaration(n)) return 'interface';
  if (ts.isTypeAliasDeclaration(n)) return 'type';
  if (ts.isEnumDeclaration(n)) return 'enum';
  if (ts.isModuleDeclaration(n)) return 'namespace';
  if (ts.isMethodDeclaration(n) || ts.isMethodSignature(n)) return 'method';
  if (ts.isConstructorDeclaration(n)) return 'constructor';
  if (ts.isGetAccessorDeclaration(n)) return 'getter';
  if (ts.isSetAccessorDeclaration(n)) return 'setter';
}

function declaration(n) {
  if (ts.isVariableDeclaration(n)) {
    const kind = n.initializer && tsSymbolKind(n.initializer);
    if (kind || ts.isVariableStatement(n.parent.parent) && ts.isSourceFile(n.parent.parent.parent)) {
      return {name: syntacticName(n.name), kind: kind || 'binding'};
    }
  }
  if (ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isClassExpression(n)) return;
  const kind = tsSymbolKind(n);
  if (!kind) return;
  const isDefault = n.modifiers?.some(x => x.kind === ts.SyntaxKind.DefaultKeyword);
  return {kind, name: syntacticName(n.name) || (kind === 'constructor' ? 'constructor' : isDefault ? 'default' : '')};
}

function tsRelations(n, index, line) {
  if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
    if (!n.moduleSpecifier) {
      if (n.exportClause && ts.isNamedExports(n.exportClause)) {
        for (const e of n.exportClause.elements) reference(index, e.name.text, 'export', line);
      }
      return;
    }
    const bindings = n.importClause?.namedBindings;
    const namedOnlyTypes = bindings && ts.isNamedImports(bindings) && bindings.elements.length > 0 &&
        bindings.elements.every(e => e.isTypeOnly) && !n.importClause.name;
    const typeOnly = n.isTypeOnly || n.importClause?.isTypeOnly || namedOnlyTypes;
    const kind = typeOnly ? 'type' : ts.isExportDeclaration(n) ? 'reexport' : 'import';
    addImport(index, n.moduleSpecifier.text, kind, line);
    return;
  }
  if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference)) {
    addImport(index, n.moduleReference.expression?.text, n.isTypeOnly ? 'type' : 'require', line);
    return;
  }
  if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
    reference(index, syntacticName(n.tagName), 'jsx', line);
    for (const p of n.attributes.properties) {
      if (!ts.isJsxAttribute(p) || !p.name.text?.startsWith('on')) continue;
      const expr = p.initializer && ts.isJsxExpression(p.initializer) && p.initializer.expression;
      if (expr) reference(index, syntacticName(expr), 'jsx-handler', line);
    }
    return;
  }
  if (!ts.isCallExpression(n) && !ts.isNewExpression(n)) return;
  const dynamicImport = n.expression.kind === ts.SyntaxKind.ImportKeyword;
  const callee = syntacticName(n.expression);
  const isRequire = callee === 'require' && ts.isCallExpression(n);
  const arg = n.arguments?.[0];
  const shape = callee === 'requestKhata' ? 'api-operation-candidate' :
    callee === 'registerPlugin' ? 'native-bridge-call-candidate' : '';
  if (shape) {
    const contract = arg && ts.isStringLiteral(arg) && arg.text;
    if (contract && /^[a-z][a-z0-9-]{0,63}$/iu.test(contract)) reference(index, contract, shape, line);
    else index.unknowns.push('DYNAMIC_API_OR_NATIVE_CONTRACT');
  }
  if (dynamicImport || isRequire) {
    // require can be shadowed: its textual edge is explicitly a candidate.
    addImport(index, arg && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) ? arg.text : undefined, dynamicImport ? 'dynamic-literal' : 'require-candidate', line);
  }
  if (!dynamicImport) reference(index, callee, ts.isNewExpression(n) ? 'construct' : 'call', line);
}

function typescript(path, text, kind) {
  const index = output(ts.ScriptKind[kind].toLowerCase(), 'compiler-ast');
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
  const seen = new Map();
  const line = offset => sf.getLineAndCharacterOfPosition(offset).line;
  const visit = (n, owner) => {
    let scope = owner;
    if (n.kind !== ts.SyntaxKind.SourceFile) {
      const d = declaration(n);
      const start = n.getStart(sf);
      if (d?.name) {
        scope = owner ? owner + '.' + d.name : d.name;
        addSymbol(index, seen, scope, d.kind, row(line(start), line(Math.max(start, n.end - 1))), text.slice(start, n.end));
        const modifiers = ts.isVariableDeclaration(n) && ts.isVariableStatement(n.parent.parent)
          ? n.parent.parent.modifiers : n.modifiers;
        if (modifiers?.some(p => p.kind === ts.SyntaxKind.ExportKeyword)) reference(index, scope, 'export', line(start) + 1);
      } else if (d) index.unknowns.push('ANONYMOUS_OR_COMPUTED_DECLARATION');
      tsRelations(n, index, line(start) + 1);
    }
    ts.forEachChild(n, child => visit(child, scope));
  };
  visit(sf, '');
  index.unknowns.push('REFERENCES_ARE_SYNTACTIC_NOT_BINDING_RESOLVED');
  if (sf.parseDiagnostics.length) index.unknowns.push('RECOVERED_AST_SYNTAX_ERRORS');
  return index;
}

function yaml(text) {
  const index = output('yaml', 'grammar-ast');
  const lines = new LineCounter();
  const seen = new Map();
  const doc = parseDocument(text, {lineCounter: lines, prettyErrors:false, uniqueKeys:true, logLevel:'silent'});
  if (doc.errors.length || doc.warnings.length) index.unknowns.push('YAML_PARSE_ERROR_OR_WARNING');
  const visit = (node, owner) => {
    if (isSeq(node)) {
      index.unknowns.push('YAML_SEQUENCE_POSITIONS_MAY_SHIFT');
      node.items.forEach((item,i)=>visit(item, owner+'['+i+']'));
      return;
    }
    if (!isMap(node)) return;
    for (const {key,value} of node.items) {
      if (!isScalar(key) || typeof key.value !== 'string' || !knownName.test(key.value)) {
        index.unknowns.push('YAML_UNINDEXED_KEY');
        continue;
      }
      const name = owner ? owner + '.' + key.value : key.value;
      const start = key.range[0], end = value?.range?.[1] ?? key.range[1];
      addSymbol(index, seen, name, 'key', row(lines.linePos(start).line - 1, lines.linePos(Math.max(start,end-1)).line - 1), text.slice(start,end));
      if (key.value === 'uses' && isScalar(value) && typeof value.value === 'string') {
        addImport(index,value.value,'workflow-action-candidate',lines.linePos(start).line);
      }
      visit(value,name);
    }
  };
  visit(doc.contents, '');
  index.unknowns.push('YAML_VALUES_ALIASES_AND_RUNTIME_ACTIONS_NOT_RESOLVED');
  return index;
}

function xml(path,text) {
  const index=output('xml','grammar-events');
  const lines = new LineCounter();
  lines.addNewLine(0);
  for(const m of text.matchAll(/\n/gu)) lines.addNewLine(m.index+1);
  const parser=new SaxesParser({xmlns:false});
  const namedKinds=new Set(['activity','activity-alias','receiver','service','provider','uses-permission','permission','action','category','uses-feature']);
  const manifest=path.endsWith('/AndroidManifest.xml') || path==='AndroidManifest.xml';
  const scopes=[], seen=new Map();
  let opening=0, error=false, depthLimit=false, dtd=false;
  parser.on('error',()=>{error=true;});
  parser.on('doctype',()=>{dtd=true;});
  parser.on('opentagstart',()=>{opening=text.lastIndexOf('<',parser.position-1);});
  parser.on('opentag',({name,attributes})=>{
    const id=attributes['android:name'] ?? (manifest ? undefined : attributes.name);
    const safeId=typeof id==='string'&&id.length<=180&&knownName.test(id) ? id : '';
    if(scopes.length>=64) depthLimit=true;
    const part=safeId ? name+'.'+safeId : name;
    const start=Math.max(0,opening), line=lines.linePos(start).line;
    scopes.push({name: part, start, line});
    if(manifest&&namedKinds.has(name)&&safeId&&scopes.length<=64) reference(index,safeId,'android-'+name+'-declaration',line);
  });
  parser.on('closetag',()=>{
    if(scopes.length<=64) {
      const entry=scopes.at(-1);
      if(!entry)return;
      const qualified=scopes.map(s=>s.name).join('.');
      addSymbol(index,seen,qualified,'element',{start:entry.line,end:lines.linePos(Math.max(entry.start,parser.position-1)).line},
        text.slice(entry.start,parser.position));
    }
    scopes.pop();
  });
  try { parser.write(text).close(); } catch { error=true; }
  if(error||dtd) {
    const fallback=output('xml','path-only');
    fallback.unknowns.push(error?'XML_SYNTAX_UNSUPPORTED':'XML_DTD_NOT_ANALYZED');
    return fallback;
  }
  if(depthLimit) index.unknowns.push('XML_DEPTH_LIMIT');
  index.unknowns.push('XML_ATTRIBUTE_VALUES_NOT_EXPORTED_EXCEPT_VALIDATED_NAMES');
  return index;
}

function jsonKeys(path, text) {
  const index = output('json', 'compiler-ast');
  if (/\b(?:lock|shrinkwrap)\.json$/u.test(path)) {
    index.level = 'path-only';
    index.unknowns.push('LOCKFILE_TRACKED_AS_CONTENT_IDENTITY_NOT_A_RUNTIME_GRAPH');
    return index;
  }
  const sf = ts.parseJsonText(path, text);
  const expr = sf.statements[0]?.expression;
  const seen = new Map();
  const line = offset => sf.getLineAndCharacterOfPosition(offset).line;
  const visit = (node, owner) => {
    if (!node || !ts.isObjectLiteralExpression(node)) return;
    for (const p of node.properties) {
      const key = p.name?.text;
      if (!key || !knownName.test(key)) {
        index.unknowns.push('JSON_UNINDEXED_KEY');
        continue;
      }
      const name = owner ? owner + '.' + key : key;
      const start = p.getStart(sf);
      addSymbol(index, seen, name, 'key', row(line(start),line(Math.max(start,p.end - 1))),text.slice(start,p.end));
      visit(p.initializer,name);
    }
  };
  visit(expr, '');
  if (sf.parseDiagnostics.length) index.unknowns.push('JSON_RECOVERED_SYNTAX_ERRORS');
  index.unknowns.push('JSON_VALUES_AND_ARRAY_RELATIONSHIPS_NOT_RESOLVED');
  return index;
}

/** A deliberately partial tokenizer. Quoted bodies/comments are opaque, not code. */
function lex(text, language) {
  const pattern = language === 'sql'
    ? /\s+|--[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|\$(?:[a-z_]\w*)?\$|"(?:""|[^"])*"|'(?:''|[^'])*'|[\p{L}_$][\p{L}\p{N}_$]*|./gisu
    : language === 'python'
      ? /\s+|#[^\r\n]*|(?:'''[\s\S]*?(?:'''|$)|"""[\s\S]*?(?:"""|$))|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[\p{L}_$][\p{L}\p{N}_$]*|./gsu
      : language === 'shell'
        ? /\s+|#[^\r\n]*|"(?:\\[\s\S]|[^"\\])*"|'[^']*'|`[^`]*`|<<-?|[\p{L}_$][\p{L}\p{N}_$]*|./gsu
        : /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"""[\s\S]*?(?:"""|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[\p{L}_$][\p{L}\p{N}_$]*|./gsu;
  const tokens = [];
  let line = 1, lineStart = 0;
  let m;
  while ((m=pattern.exec(text))) {
    let value = m[0];
    const at = m.index;
    const col = at - lineStart;
    let kind = /^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(value) ? 'word' : 'punctuation';
    if (/^['"`]/u.test(value)) kind = 'quoted';
    if (language === 'sql' && /^\$(?:[a-z_]\w*)?\$$/iu.test(value)) {
      const closing = text.indexOf(value, at+value.length);
      pattern.lastIndex = closing >= 0 ? closing + value.length : text.length;
      value = text.slice(at,pattern.lastIndex);
    } else if (!/^(?:\s|\/\/|\/\*|--|#)/u.test(value)) {
      tokens.push({value, at, end:at+value.length, line, col, kind});
    }
    const breaks = value.match(/\n/gu);
    if (breaks) {
      line += breaks.length;
      lineStart = at + value.lastIndexOf('\n') + 1;
    }
  }
  return tokens;
}

function qualified(tokens, at, permitQuoted = false) {
  const pieces = [];
  let i = at;
  while (tokens[i]?.kind === 'word' || permitQuoted && /^"[\p{L}_][\p{L}\p{N}_]*"$/u.test(tokens[i]?.value ?? '')) {
    pieces.push(tokens[i].value.replaceAll('"',''));
    i++;
    if (tokens[i]?.value !== '.' || tokens[i+1]?.line !== tokens[i].line) break;
    i++;
  }
  return {name:pieces.join('.'), end:i};
}

function statementEnd(tokens, at, fallback) {
  for (let i = at; i < tokens.length; i++) if (tokens[i].value === ';') return tokens[i];
  return fallback;
}

function sqlTokens(tokens, index, add) {
  const lower = i => tokens[i]?.kind === 'word' ? tokens[i].value.toLowerCase() : '';
  const relationKinds = new Set(['table','view','index','function','procedure','trigger','policy','type','schema','sequence']);
  tokens.forEach((token,i) => {
    let kindAt = i+1;
    const verb = lower(i);
    if (verb === 'create' && lower(i+1) === 'or' && lower(i+2) === 'replace') kindAt += 2;
    if (verb === 'create' && lower(kindAt) === 'unique') kindAt++;
    let kind = lower(kindAt);
    if (kind === 'materialized' && lower(kindAt+1) === 'view') {kind='materialized-view'; kindAt++;}
    if (['create','alter','drop'].includes(verb) && (relationKinds.has(kind) || kind === 'materialized-view')) {
      let at = kindAt+1;
      if (lower(at)==='if') at += lower(at+1)==='not' ? 3 : 2;
      const decl = qualified(tokens,at,true);
      if (decl.name) add(decl.name,verb+'-'+kind,token,statementEnd(tokens,decl.end,tokens[decl.end-1]));
      else index.unknowns.push('SQL_UNRESOLVED_DDL');
    }
    const relationAt = lower(i)==='into' && ['insert','merge'].includes(lower(i-1)) ? i+1
      : ['from','join'].includes(verb) || verb==='update' && lower(i-1)!=='do' ? i+1 : null;
    if (relationAt===null) return;
    const rel = qualified(tokens,relationAt,true).name;
    if (rel) reference(index,rel, ['from','join'].includes(verb) ? 'sql-read-candidate' : 'sql-write-candidate',token.line);
  });
  index.unknowns.push('SQL_TOKEN_INDEX_NO_BINDINGS_OR_DOLLAR_BODY_ANALYSIS');
}

function matching(tokens, i, start, end) {
  let depth = 0;
  for (let k=i; k<tokens.length; k++) {
    if (tokens[k].value===start) depth++;
    if (tokens[k].value===end && --depth===0) return k;
  }
  return -1;
}

function pythonTokens(tokens,index,add) {
  const scopes=[];
  tokens.forEach((token,i) => {
    if (i>0 && tokens[i-1].line===token.line && tokens[i-1].value!=='async') return;
    if (tokens[i-1]?.value !== 'async') while (scopes.length && token.col<=scopes.at(-1).col) scopes.pop();
    if (['def','class'].includes(token.value) && tokens[i+1]?.kind==='word') {
      const col = tokens[i-1]?.value==='async' && tokens[i-1]?.line===token.line ? tokens[i-1].col : token.col;
      const name=[...scopes.map(s=>s.name),tokens[i+1].value].join('.');
      const next = tokens.findIndex((t,j)=>j>i && t.line>token.line && t.col<=col && tokens[j-1]?.line!==t.line);
      add(name,token.value==='def'?'function':'class',token,tokens[next===-1?tokens.length-1:next-1]);
      scopes.push({name:tokens[i+1].value,col});
    }
    if (token.value==='from' || token.value==='import') {
      let at=i+1;
      while (tokens[at]?.value==='.') at++;
      const dep=qualified(tokens,at);
      const leading=tokens.slice(i+1,at).map(t=>t.value).join('');
      addImport(index,leading+dep.name,'import-candidate',token.line);
    }
  });
  index.unknowns.push('PYTHON_TOKEN_INDEX_INDENTATION_APPROXIMATION_DYNAMIC_IMPORTS_UNRESOLVED');
}

function jvmTokens(tokens,index,add,language) {
  const classes=new Set(['class','interface','object','enum','record']);
  const scopes=[];
  // Skip already inspected brace interiors for candidate methods unless they contain named declarations.
  tokens.forEach((token,i) => {
    while(scopes.length && scopes.at(-1).end<i) scopes.pop();
    if (token.value==='import' || token.value==='package') {
      const dep=qualified(tokens,i+(tokens[i+1]?.value==='static'?2:1)).name;
      if (token.value==='import') addImport(index,dep,'import-candidate',token.line);
      else reference(index,dep,'package',token.line);
    }
    if (token.value==='CapacitorPlugin' && tokens[i-1]?.value==='@' && tokens[i+1]?.value==='(' &&
        tokens[i+2]?.value==='name' && tokens[i+3]?.value==='=') {
      const declared = /^"([A-Za-z][A-Za-z0-9]{0,63})"$/u.exec(tokens[i+4]?.value ?? '');
      if (declared) reference(index,declared[1],'native-bridge-decl-candidate',token.line);
      else index.unknowns.push('UNRESOLVED_NATIVE_BRIDGE_DECLARATION');
    }
    if (classes.has(token.value) && tokens[i+1]?.kind==='word' && tokens[i-1]?.value!=='.') {
      if (classes.has(tokens[i+1].value)) return;
      const name=tokens[i+1].value, open=tokens.findIndex((t,j)=>j>i && ['{',';'].includes(t.value));
      const end=open>=0 && tokens[open].value==='{' ? matching(tokens,open,'{','}') : -1;
      const path=[...scopes.map(s=>s.name),name].join('.');
      if(end>=0) scopes.push({name,end,open});
      add(path,token.value,token,tokens[end>=0?end:i+1]);
      return;
    }
    if(token.value==='fun' && tokens[i+1]?.kind==='word' && tokens[i+2]?.value==='(') {
      const close=matching(tokens,i+2,'(',')');
      let body=close+1;
      if (close>=0 && tokens[body]?.value===':') {
        while (tokens[body]?.line===tokens[close].line && !['{','=',';','}'].includes(tokens[body].value)) body++;
      }
      const brace=close>=0&&tokens[body]?.value==='{'?matching(tokens,body,'{','}'):-1;
      if(brace<0 && tokens[body]?.value==='=') {
        while (tokens[body+1]?.line===tokens[body].line && ![';','}'].includes(tokens[body+1].value)) body++;
      } else if (brace<0) body=Math.max(i+1,body-1);
      add([...scopes.map(x=>x.name),tokens[i+1].value].join('.'),'function',token,tokens[brace>=0?brace:body]);
    }
    if (language==='java' && token.kind==='word' && !['if','catch','while','switch','for','synchronized'].includes(token.value) && scopes.length && tokens[i+1]?.value==='(' &&
        tokens[i-1]?.kind==='word' && !['return','new','throw','case','yield'].includes(tokens[i-1].value)) {
      const close=matching(tokens,i+1,'(',')');
      const after=close>=0 ? tokens[close+1]?.value : '';
      if (after==='{') {
        const end=matching(tokens,close+1,'{','}');
        add([...scopes.map(x=>x.name),token.value].join('.'),'method-candidate',token,tokens[end>=0?end:close]);
      }
    }
  });
  index.unknowns.push('JVM_TOKEN_INDEX_NO_OVERLOAD_DISPATCH_REFLECTION_OR_GRADLE_EXECUTION');
}

function shellTokens(tokens,index,add) {
  if(tokens.some(t=>t.value==='<<' || t.value==='<<-')) {
    index.unknowns.push('SHELL_HEREDOC_UNSUPPORTED_FILE_PATH_ONLY');
    return;
  }
  tokens.forEach((token,i) => {
    if(i>0 && tokens[i-1].line===token.line && tokens[i-1].value!=='function') return;
    if(token.value==='source' || token.value==='.') {
      const arg=tokens[i+1];
      if(arg?.kind==='quoted' && arg.line===token.line) addImport(index,arg.value.slice(1,-1),'source-candidate',token.line);
      else index.unknowns.push('SHELL_DYNAMIC_OR_UNQUOTED_SOURCE');
      return;
    }
    if(token.kind==='word' && tokens[i+1]?.value==='(' && tokens[i+2]?.value===')' && tokens[i+3]?.value==='{') {
      const end=matching(tokens,i+3,'{','}');
      if(end>=0) add(token.value,'function',token,tokens[end]);
    }
  });
  index.unknowns.push('SHELL_TOKEN_INDEX_INTERPOLATION_AND_COMMAND_SUBSTITUTION_UNRESOLVED');
}

function tokenIndex(language,text) {
  const index=output(language,'partial-token-index');
  const tokens=lex(text,language);
  const seen=new Map();
  const add=(name,kind,a,b)=>addSymbol(index,seen,name,kind,{start:a.line,end:b.line},text.slice(a.at,b.end));
  if(language==='sql') sqlTokens(tokens,index,add);
  else if(language==='python') pythonTokens(tokens,index,add);
  else if(language==='shell') shellTokens(tokens,index,add);
  else jvmTokens(tokens,index,add,language);
  return index;
}

export function inspectSource(path,text) {
  const ext=extname(path).toLowerCase();
  let index;
  if (typeof text !== 'string') {
    index=output(ext.slice(1)||'unknown','path-only');
    index.unknowns.push('CONTENT_NOT_AVAILABLE_OR_BINARY');
  } else if (sourceKinds.has(ext)) index=typescript(path,text,sourceKinds.get(ext));
  else if (ext==='.yaml'||ext==='.yml') index=yaml(text);
  else if (ext==='.json'||ext==='.jsonc') index=jsonKeys(path,text);
  else if (ext==='.xml') index=xml(path,text);
  else if (simpleKinds.has(ext)) index=tokenIndex(simpleKinds.get(ext),text);
  else {
    index=output(ext.slice(1)||'unknown','path-only');
    index.unknowns.push('UNSUPPORTED_LANGUAGE_OR_FORMAT');
  }
  index.unknowns=[...new Set(index.unknowns)].sort();
  return index;
}
