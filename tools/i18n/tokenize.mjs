// lang-en：给 i18n 工具用的小 JS 分词器（不是完整的解析器，够用来找字符串字面量）。
// 认得：// 和 /* */ 注释、'…' / "…" 字符串、`…${…}…` 模板、正则字面量（按前一个记号猜）、标识符、标点。
// 每个记号带 { t, v, line, s, e }：t = com | str | tpl | re | id | p；s / e 是在源码里的起止下标（改写源码用）。
export const HAN = /[㐀-鿿]/;

export function tokenize(src) {
  const out = [];
  let i = 0, line = 1, prev = '';
  const n = src.length;
  const regexOK = () => {
    if (!prev) return true;
    if (/^[\w$]+$/.test(prev)) return /^(return|typeof|case|do|else|in|of|new|delete|void|throw|instanceof|yield|await)$/.test(prev);
    return !/[)\]}]$/.test(prev);
  };
  function readStr(q) {
    const s = i, l = line;
    i++;
    let v = '';
    while (i < n && src[i] !== q) {
      if (src[i] === '\\') {
        v += src.substr(i, 2);
        i += 2;
        continue;
      }
      if (src[i] === '\n') line++;
      v += src[i++];
    }
    i++;
    return { t: 'str', v, line: l, s, e: i, q };
  }
  function readTpl() {
    const s = i, l = line;
    i++;
    const parts = [];
    let cur = '';
    while (i < n) {
      const c = src[i];
      if (c === '\\') {
        cur += src.substr(i, 2);
        i += 2;
        continue;
      }
      if (c === '`') {
        i++;
        break;
      }
      if (c === '$' && src[i + 1] === '{') {
        parts.push(cur);
        cur = '';
        i += 2;
        let d = 1;
        while (i < n && d) {
          const x = src[i];
          if (x === '{') d++;
          else if (x === '}') {
            if (!--d) break;
          } else if (x === '`') {
            out.push(readTpl());
            continue;
          } else if (x === '"' || x === "'") {
            out.push(readStr(x));
            continue;
          } else if (x === '\n') line++;
          i++;
        }
        i++;
        continue;
      }
      if (c === '\n') line++;
      cur += c;
      i++;
    }
    parts.push(cur);
    return { t: 'tpl', v: parts.join('${}'), parts, line: l, s, e: i };
  }
  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      const s = i;
      while (i < n && src[i] !== '\n') i++;
      out.push({ t: 'com', v: src.slice(s, i), line, s, e: i });
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const s = i, l = line;
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line++;
        i++;
      }
      i += 2;
      out.push({ t: 'com', v: src.slice(s, i), line: l, s, e: i });
      continue;
    }
    if (c === '"' || c === "'") {
      out.push(readStr(c));
      prev = 'str)';
      continue;
    }
    if (c === '`') {
      out.push(readTpl());
      prev = 'tpl)';
      continue;
    }
    if (c === '/' && regexOK()) {
      const s = i;
      i++;
      let cls = false;
      while (i < n) {
        const d = src[i];
        if (d === '\\') {
          i += 2;
          continue;
        }
        if (d === '[') cls = true;
        else if (d === ']') cls = false;
        else if (d === '/' && !cls) break;
        else if (d === '\n') break;
        i++;
      }
      i++;
      while (/[a-z]/.test(src[i] || '')) i++;
      out.push({ t: 're', v: src.slice(s, i), line, s, e: i });
      prev = 're)';
      continue;
    }
    if (/[\w$]/.test(c)) {
      const s = i;
      while (i < n && /[\w$]/.test(src[i])) i++;
      prev = src.slice(s, i);
      out.push({ t: 'id', v: prev, line, s, e: i });
      continue;
    }
    prev = c;
    out.push({ t: 'p', v: c, line, s: i, e: i + 1 });
    i++;
  }
  return out;
}

// 字符串字面量的「上下文」：去掉注释后的记号表里，第 k 个记号（一个字符串）
//   call：它所在的调用（最近一层没闭合的「(」前面的名字，带一层 a.b）；
//   wrapped：它就是 G.T( / G.TF( 的第一个实参；
//   composed：它是拼句子的一段（自己，或包住它的三元 / 括号组，左右挨着「+」）。
export function context(toks, k) {
  const v = (j) => (toks[j] ? toks[j].v : '');
  const wrapped = v(k - 1) === '(' && (v(k - 2) === 'T' || v(k - 2) === 'TF') && v(k - 3) === '.' && v(k - 4) === 'G';
  let call = null;
  const calls = []; // 由里到外所有包住它的调用名（判断是不是在 console.warn(…) 里面）
  {
    let d = 0;
    for (let j = k - 1; j >= 0 && j > k - 1500; j--) {
      const x = v(j);
      if (x === ')' || x === ']' || x === '}') d++;
      else if (x === '(' || x === '[' || x === '{') {
        if (d === 0) {
          if (x === '{' && v(j - 1) === ')') break; // 进了函数体，外面的调用不算
          if (x === '(' && toks[j - 1] && toks[j - 1].t === 'id') calls.push((v(j - 2) === '.' && toks[j - 3] && toks[j - 3].t === 'id' ? v(j - 3) + '.' : '') + v(j - 1));
        } else d--;
      } else if (d === 0 && x === ';') break;
    }
  }
  {
    let d = 0;
    for (let j = k - 1; j >= 0 && j > k - 600; j--) {
      const x = v(j);
      if (x === ')' || x === ']' || x === '}') d++;
      else if (x === '(' || x === '[' || x === '{') {
        if (d === 0) {
          if (x === '(' && toks[j - 1] && toks[j - 1].t === 'id') call = (v(j - 2) === '.' && toks[j - 3] && toks[j - 3].t === 'id' ? v(j - 3) + '.' : '') + v(j - 1);
          break;
        }
        d--;
      }
    }
  }
  let composed = false, a = k, b = k;
  for (let guard = 0; guard < 8; guard++) {
    // 挨着「+」的另一边是纯标签的字面量（左边以 > 结尾 / 右边以 < 开头）不算拼句：那只是把一整段话放进 HTML
    const markL = toks[a - 2] && toks[a - 2].t === 'str' && />\s*$/.test(toks[a - 2].v) && !HAN.test(toks[a - 2].v);
    const markR = toks[b + 2] && toks[b + 2].t === 'str' && /^\s*</.test(toks[b + 2].v) && !HAN.test(toks[b + 2].v);
    if ((v(a - 1) === '+' && !markL) || (v(b + 1) === '+' && !markR)) {
      composed = true;
      break;
    }
    if (v(a - 1) === '+' || v(b + 1) === '+') break;
    // 往外扩到包住它的「(」组：中间同一层只许有三元的 ? : 和 || && ??（遇到 , ; = return 就是实参 / 语句的边界，停）
    let d = 0, L = -1;
    for (let j = a - 1; j >= 0 && j > a - 400; j--) {
      const x = v(j);
      if (x === ')' || x === ']' || x === '}') d++;
      else if (x === '(' || x === '[' || x === '{') {
        if (d === 0) {
          L = j;
          break;
        }
        d--;
      } else if (d === 0 && (x === ',' || x === ';' || x === '=' || x === 'return')) break;
    }
    if (L < 0 || v(L) !== '(' || (toks[L - 1] && (toks[L - 1].t === 'id' || v(L - 1) === ')' || v(L - 1) === ']'))) break;
    let R = -1;
    d = 0;
    for (let j = L + 1; j < toks.length && j < L + 800; j++) {
      const x = v(j);
      if (x === '(' || x === '[' || x === '{') d++;
      else if (x === ')' || x === ']' || x === '}') {
        if (d === 0) {
          R = j;
          break;
        }
        d--;
      } else if (d === 0 && (x === ',' || x === ';')) break;
    }
    if (R < 0) break;
    a = L;
    b = R;
  }
  return { call, calls, wrapped, composed };
}
