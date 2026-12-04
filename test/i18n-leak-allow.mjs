// lang-en 漏翻扫描（test/i18n-leak.mjs）的登记表：英文画面上还允许出现的汉字。英文已对外（lang-launch），这里只放真正的例外：
// 故意写成中文的字（语言切换键上的「中文」）。没翻的文字不许登记进来，补上英文（docs/i18n.md「以后加文字」）。
// 每条 { m: 字符串（全等）或正则, screens?: [只在这些画面], why: 为什么是例外 }；前缀 dom: / attr: / canvas: 是在哪儿看见的。
export const ALLOW = [
  { m: 'dom:中文', why: '故意的：语言切换键上中文写成「中文」' },
];
