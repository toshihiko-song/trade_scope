/** Local (bundled) Monaco setup with a pinelite language and TradeScope themes — no CDN. */
import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor/editor/editor.api'
import 'monaco-editor/editor/contrib/find/browser/findController'
import 'monaco-editor/editor/contrib/comment/browser/comment'
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching'
import 'monaco-editor/editor/contrib/suggest/browser/suggestController'
import 'monaco-editor/editor/contrib/wordHighlighter/browser/wordHighlighter'
import 'monaco-editor/editor/contrib/hover/browser/hoverContribution'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }
loader.config({ monaco })

export const PINE = 'pinelite'

const NAMESPACES: Record<string, string[]> = {
  ta: [
    'sma', 'ema', 'rma', 'wma', 'vwma', 'hma', 'rsi', 'macd', 'bb', 'atr', 'tr', 'stoch', 'cci', 'vwap', 'mom', 'roc',
    'crossover', 'crossunder', 'cross', 'highest', 'lowest', 'change', 'pivothigh', 'pivotlow', 'supertrend', 'stdev',
    'cum', 'barssince', 'valuewhen', 'rising', 'falling', 'dmi', 'mfi', 'wpr', 'swma', 'alma', 'linreg', 'median',
    'variance', 'dev', 'percentrank', 'highestbars', 'lowestbars', 'bbw', 'kc',
  ],
  math: ['abs', 'max', 'min', 'round', 'floor', 'ceil', 'sqrt', 'pow', 'log', 'log10', 'exp', 'sign', 'avg', 'sum'],
  input: ['int', 'float', 'bool', 'string', 'color', 'source', 'timeframe'],
  color: ['new', 'rgb', 'red', 'green', 'blue', 'orange', 'yellow', 'purple', 'teal', 'aqua', 'lime', 'white', 'black', 'gray', 'silver', 'fuchsia', 'maroon', 'navy', 'olive'],
  shape: ['triangleup', 'triangledown', 'circle', 'cross', 'xcross', 'diamond', 'square', 'arrowup', 'arrowdown', 'labelup', 'labeldown', 'flag'],
  location: ['abovebar', 'belowbar', 'top', 'bottom', 'absolute'],
  size: ['tiny', 'small', 'normal', 'large', 'huge', 'auto'],
  plot: ['style_line', 'style_stepline', 'style_histogram', 'style_columns', 'style_circles', 'style_cross', 'style_area'],
  hline: ['style_solid', 'style_dashed', 'style_dotted'],
  str: ['tostring', 'format', 'length', 'upper', 'lower', 'contains'],
  request: ['security'],
  runtime: ['error'],
  line: ['new', 'delete', 'copy', 'set_xy1', 'set_xy2', 'set_x1', 'set_x2', 'set_y1', 'set_y2', 'set_color', 'set_width', 'set_style', 'set_extend', 'get_price', 'style_solid', 'style_dashed', 'style_dotted'],
  xloc: ['bar_index', 'bar_time'],
  extend: ['none', 'left', 'right', 'both'],
  barmerge: ['lookahead_on', 'lookahead_off', 'gaps_on', 'gaps_off'],
  barstate: ['isfirst', 'islast', 'isconfirmed', 'isrealtime', 'ishistory', 'isnew', 'islastconfirmedhistory'],
  timeframe: ['period', 'isintraday', 'isdaily', 'isweekly', 'multiplier'],
  syminfo: ['ticker', 'tickerid', 'prefix', 'mintick', 'timezone'],
  dayofweek: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
  chart: ['is_standard', 'is_heikinashi'],
}
const FUNCTIONS = ['indicator', 'plot', 'plotshape', 'plotchar', 'hline', 'fill', 'bgcolor', 'barcolor', 'alertcondition', 'alert', 'na', 'nz', 'fixnan', 'int', 'float', 'bool', 'timestamp', 'year', 'month', 'dayofmonth', 'dayofweek', 'hour', 'minute', 'second', 'weekofyear']
const VARIABLES = ['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4', 'hlcc4', 'time', 'time_close', 'bar_index', 'last_bar_index']

let registered = false

export function setupPineLanguage() {
  if (registered) return
  registered = true
  monaco.languages.register({ id: PINE })
  monaco.languages.setLanguageConfiguration(PINE, {
    comments: { lineComment: '//' },
    brackets: [
      ['(', ')'],
      ['[', ']'],
    ],
    autoClosingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
    indentationRules: { increaseIndentPattern: /^\s*(if|else|for|while)\b.*$|=>\s*$/, decreaseIndentPattern: /^\s*else\b/ },
  })
  monaco.languages.setMonarchTokensProvider(PINE, {
    keywords: ['if', 'else', 'for', 'to', 'by', 'while', 'var', 'varip', 'and', 'or', 'not', 'true', 'false', 'break', 'continue', 'switch', 'in'],
    namespaces: Object.keys(NAMESPACES),
    functions: FUNCTIONS,
    variables: VARIABLES,
    tokenizer: {
      root: [
        [/\/\/[@]version=\d+/, 'annotation'],
        [/\/\/.*$/, 'comment'],
        [/#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?\b/, 'color'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [/'([^'\\]|\\.)*'/, 'string'],
        [/\d+(\.\d+)?([eE][+-]?\d+)?/, 'number'],
        [/([a-zA-Z_]\w*)(\.)([a-zA-Z_]\w*)/, [{ cases: { '@namespaces': 'namespace', '@default': 'identifier' } }, 'delimiter', 'function']],
        [/[a-zA-Z_]\w*(?=\s*\()/, { cases: { '@keywords': 'keyword', '@functions': 'function', '@default': 'function.user' } }],
        [/[a-zA-Z_]\w*/, { cases: { '@keywords': 'keyword', '@variables': 'variable.builtin', na: 'keyword', '@default': 'identifier' } }],
        [/:=|=>|==|!=|<=|>=|[-+*/%<>=?:]/, 'operator'],
        [/[()[\],.]/, 'delimiter'],
      ],
    },
  } as monaco.languages.IMonarchLanguage)

  monaco.languages.registerCompletionItemProvider(PINE, {
    triggerCharacters: ['.'],
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position)
      const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn }
      const before = model.getLineContent(position.lineNumber).slice(0, word.startColumn - 1)
      const ns = /([a-zA-Z_]\w*)\.$/.exec(before)?.[1]
      const K = monaco.languages.CompletionItemKind
      if (ns && NAMESPACES[ns]) {
        return { suggestions: NAMESPACES[ns].map((m) => ({ label: m, kind: K.Function, insertText: m, range })) }
      }
      return {
        suggestions: [
          ...FUNCTIONS.map((f) => ({ label: f, kind: K.Function, insertText: f, range })),
          ...VARIABLES.map((v) => ({ label: v, kind: K.Variable, insertText: v, range })),
          ...Object.keys(NAMESPACES).map((n) => ({ label: n, kind: K.Module, insertText: n, range })),
        ],
      }
    },
  })

  const rules = (dark: boolean): monaco.editor.ITokenThemeRule[] => [
    { token: 'comment', foreground: dark ? '5d6478' : '8a90a0', fontStyle: 'italic' },
    { token: 'annotation', foreground: dark ? '7b8398' : '7a8094' },
    { token: 'keyword', foreground: dark ? 'b49cff' : '6a4ce0' },
    { token: 'namespace', foreground: dark ? '6fd3c7' : '0f8f80' },
    { token: 'function', foreground: dark ? '8fb8ff' : '2f62d8' },
    { token: 'function.user', foreground: dark ? 'e6c07b' : 'a26a00' },
    { token: 'variable.builtin', foreground: dark ? 'ff9e80' : 'c4492a' },
    { token: 'string', foreground: dark ? 'a8db8f' : '3f8a2a' },
    { token: 'number', foreground: dark ? 'f0b37e' : 'b25d00' },
    { token: 'color', foreground: dark ? 'f78fb3' : 'c2337a' },
    { token: 'operator', foreground: dark ? 'a3abbe' : '5b6275' },
  ]
  monaco.editor.defineTheme('tradescope-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: rules(true),
    colors: {
      'editor.background': '#00000000',
      'editor.lineHighlightBackground': '#ffffff08',
      'editorLineNumber.foreground': '#3c4253',
      'editorLineNumber.activeForeground': '#8b93a7',
      'editorGutter.background': '#00000000',
      'editor.selectionBackground': '#7c6cff40',
      'editorCursor.foreground': '#a594ff',
      'editorIndentGuide.background1': '#ffffff0a',
      'scrollbarSlider.background': '#ffffff14',
      'editorWidget.background': '#151821',
      'editorSuggestWidget.background': '#151821',
      'editorSuggestWidget.selectedBackground': '#7c6cff30',
    },
  })
  monaco.editor.defineTheme('tradescope-light', {
    base: 'vs',
    inherit: true,
    rules: rules(false),
    colors: {
      'editor.background': '#00000000',
      'editor.lineHighlightBackground': '#0000000a',
      'editorGutter.background': '#00000000',
      'editor.selectionBackground': '#6a4ce030',
      'editorCursor.foreground': '#6a4ce0',
    },
  })
}

export { monaco }
