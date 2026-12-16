import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const staticLimit = 2 * 1024 * 1024 // 2.0 MiB uni-app main package budget
const codeTypes = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.jsx', '.tsx'])
const markupTypes = new Set(['.vue', '.html', '.htm', '.wxml', '.svg'])
const configTypes = new Set(['.json', '.jsonc', '.yaml', '.yml', '.ini', '.toml'])
const textTypes = new Set(['.md', '.txt', '.sql', '.ps1', '.sh', '.bat', '.cmd', '.csv'])
const rules = {
	LOG: '使用了 console.log',
	DEBUGGER: '保留了 debugger 语句',
	RAW_HTML: '使用了 v-html 指令',
	CREDENTIAL: '疑似硬编码凭据，诊断已隐藏值',
	PAGE_PATH: '页面路径应由 config/routes.js 定义',
	DYNAMIC_SQL: 'SQL 首参为动态表达式，请核对标识符和参数绑定',
	STATIC_SIZE: 'apps/client/static/ 文件总字节数须小于 2 MiB (2,097,152 bytes)',
	READ_ERROR: '无法读取仓库文件',
}
const findings = new Map()
const credentialName = /^(?:password|passwd|secret|token|authorization|.*(?:api[_-]?key|(?:access|refresh|auth|jwt|session)[_-]?token|(?:client|jwt|session)[_-]?secret|secret[_-]?key|private[_-]?key|admin[_-]?(?:pass|password)))$/i
const credentialSignature = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{30,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{35})\b/g
const sqlHead = /^\s*(?:select|insert|update|delete|replace|create|alter|drop|pragma|with|begin|commit|rollback|savepoint)\b/i
const routePath = /(?:^|#)\/pages\/[^/\s'"]+/u

function record(rule, file, offset, source) {
	const line = source.slice(0, offset).split('\n').length
	const key = JSON.stringify([file, line, rule])
	findings.set(key, { file, line, rule })
}

function looksLikeCredential(value) {
	const text = value.trim()
	return text !== '' && !/^(?:Bearer|Basic|\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*|%[A-Z_][A-Z0-9_]*%|<[^>]+>)$/i.test(text)
}

function inspectConfig(source, report) {
	for (const match of source.matchAll(/^[\t ]*(?:export\s+)?["']?([\w.-]+)["']?[\t ]*[:=][\t ]*(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^#\r\n]+))/gm)) {
		if (!credentialName.test(match[1])) continue
		const value = (match[2] ?? match[3] ?? match[4]).trim()
		const isReference = /^(?:process\.env|import\.meta\.env|undefined$|null$|true$|false$)/.test(value)
		if (!isReference && looksLikeCredential(value)) report('CREDENTIAL', match.index)
	}
}

// Separate identifiers from comments, string contents and regular expressions.
function tokenize(source) {
	const parts = /(?<skip>\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)|(?<literal>"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|\x60(?:\\[\s\S]|[^\\\x60])*\x60)|(?<word>[$_\p{ID_Start}][$\p{ID_Continue}]*)|(?<punct>\?\.|\?\?|\|\||&&|=>|[^\s])/guy
	const regex = /\/(?:\\.|[^/[\r\n\\]|\[(?:\\.|[^\]\\\r\n])*\])+\/[dgimsuvy]*/y
	const beforeRegex = new Set(['=', '(', '[', '{', ':', ',', ';', '!', '&&', '||', '??', '?', '=>', 'return', 'case', 'throw'])
	const tokens = []
	while (parts.lastIndex < source.length) {
		const match = parts.exec(source)
		if (!match) break
		const { skip, literal, word, punct } = match.groups
		if (skip) continue

		const previous = tokens.at(-1)?.value
		if (punct === '/' && (previous === undefined || beforeRegex.has(previous))) {
			regex.lastIndex = match.index
			if (regex.test(source)) {
				parts.lastIndex = regex.lastIndex
				tokens.push({ value: '/', kind: 'regex', index: match.index })
				continue
			}
		}

		tokens.push({
			value: literal ? literal.slice(1, -1) : word ?? punct,
			kind: literal ? (literal[0] === '\x60' && literal.includes('${') ? 'template' : 'string') : word ? 'word' : 'punct',
			index: match.index,
		})
	}
	return tokens
}

function credentialValue(tokens, start) {
	let position = start
	if (tokens[position]?.value === 'String' && tokens[position + 1]?.value === '(') position += 2
	const scope = tokens[position]?.value === 'process' ? ['process', '.', 'env'] : ['import', '.', 'meta', '.', 'env']
	if (scope.every((part, index) => tokens[position + index]?.value === part)) {
		position += scope.length
		const access = tokens[position]?.value
		if (access === '.') position += 2
		if (access === '[' && tokens[position + 2]?.value === ']') position += 3
		if (['||', '??'].includes(tokens[position]?.value)) return tokens[position + 1]
	}
	return tokens[start]
}

function inspectJavaScript(source, file, report) {
	const tokens = tokenize(source)
	for (let index = 0; index < tokens.length; index++) {
		const token = tokens[index]
		const previous = tokens[index - 1]?.value
		const next = tokens[index + 1]?.value
		const after = tokens[index + 2]?.value
		if (token.kind === 'word' && token.value === 'console') {
			const direct = (next === '.' || next === '?.') && after === 'log'
			const computedIndex = next === '?.' ? index + 2 : index + 1
			const computed = tokens[computedIndex]?.value === '[' &&
				tokens[computedIndex + 1]?.value === 'log' && tokens[computedIndex + 2]?.value === ']'
			if (direct || computed) report('LOG', token.index)
		}
		if (token.kind === 'word' && token.value === 'debugger' && !['.', '?.'].includes(previous) && ![':', '('].includes(next)) {
			report('DEBUGGER', token.index)
		}
		if (file !== 'apps/client/config/routes.js' && ['string', 'template'].includes(token.kind) && routePath.test(token.value)) {
			report('PAGE_PATH', token.index)
		}
		if (credentialName.test(token.value) && ['word', 'string'].includes(token.kind) && [':', '='].includes(next)) {
			const receiver = tokens[index - 2]?.value
			const value = credentialValue(tokens, index + 2)
			const validationMessage = token.value === 'password' && (
				(previous === '.' && /errors?$/i.test(receiver ?? '')) ||
				(previous === '{' && receiver === '=' && /errors?$/i.test(tokens[index - 3]?.value ?? ''))
			)
			const storageKey = token.value === 'TOKEN' && next === ':' && /^[a-z0-9]+[_.-]token$/i.test(value?.value ?? '')
			if (!validationMessage && !storageKey && value?.kind === 'string' && looksLikeCredential(value.value)) {
				report('CREDENTIAL', token.index)
			}
		}
		if (['prepare', 'exec', 'query'].includes(token.value) && ['.', '?.'].includes(previous) && next === '(') {
			const first = tokens[index + 2]
			const second = tokens[index + 3]
			const receiver = tokens[index - 2]?.value
			const likelySql = token.value === 'prepare' || /^(?:db|database|sqlite|connection|conn)$/i.test(receiver ?? '') || sqlHead.test(first?.value ?? '')
			const singleLiteral = first?.kind === 'string' && [')', ','].includes(second?.value)
			if (likelySql && !singleLiteral) report('DYNAMIC_SQL', token.index)
		}
	}
}

function inspectMarkup(source, file, report) {
	const markup = source
		.replace(/<!--[\s\S]*?-->/g, match => match.replace(/[^\r\n]/g, ' '))
		.replace(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi, (match, code, index) => {
			const start = index + match.indexOf('>') + 1
			inspectJavaScript(code, file, (rule, offset) => report(rule, start + offset))
			return match.replace(/[^\r\n]/g, ' ')
		})
	for (const tag of markup.matchAll(/<[a-z][\w:-]*(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
		const attrs = /\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
		for (const attr of tag[0].matchAll(attrs)) {
			const [, name] = attr
			const value = attr[2] ?? attr[3] ?? attr[4]
			const offset = tag.index + attr.index
			if (/^v-html(?:[.:]|$)/i.test(name)) report('RAW_HTML', offset)
			if (value && /(?:^|:)(?:href|url)$/.test(name) && routePath.test(value)) report('PAGE_PATH', offset)
			if (value && /^(?:v-bind:|:|v-on:|@)/.test(name)) {
				inspectJavaScript(value, file, rule => report(rule, offset))
			}
		}
	}
}

function checkRepository() {
	// Git enumerates tracked and non-ignored files so local configuration stays private.
	const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
		cwd: root,
		encoding: 'utf8',
		maxBuffer: 32 * 1024 * 1024,
	}).split('\0').filter(Boolean)
	let scanned = 0
	let staticFiles = 0
	let staticBytes = 0
	for (const file of [...new Set(files)].sort()) {
		const type = extname(file).toLowerCase()
		const isScript = codeTypes.has(type)
		const isMarkup = markupTypes.has(type)
		const isStatic = file.startsWith('apps/client/static/')
		const isConfig = configTypes.has(type) || /^(?:\.env(?:\.|$)|\.npmrc$)/.test(basename(file))
		const isText = isScript || isMarkup || isConfig || textTypes.has(type)
		if (!isStatic && !isText) continue
		const path = join(root, file)
		try {
			const info = lstatSync(path, { throwIfNoEntry: false })
			if (!info) continue
			if (!info.isFile()) {
				record('READ_ERROR', file, 0, '')
				continue
			}
			if (isStatic) {
				staticBytes += info.size
				staticFiles++
			}
			if (!isText) continue
			const source = readFileSync(path, 'utf8')
			const report = (rule, offset) => record(rule, file, offset, source)
			scanned++
			if (isScript || type === '.json' || type === '.jsonc') inspectJavaScript(source, file, report)
			if (isMarkup) inspectMarkup(source, file, report)
			if (isConfig) inspectConfig(source, report)
			for (const match of source.matchAll(credentialSignature)) report('CREDENTIAL', match.index)
		} catch (error) {
			if (typeof error.code !== 'string') throw error
			record('READ_ERROR', file, 0, '')
		}
	}
	if (staticBytes >= staticLimit) record('STATIC_SIZE', 'apps/client/static/', 0, '')
	process.stdout.write('静态门禁 · 扫描 ' + scanned + ' 份文本 · apps/client/static/ ' + staticFiles + ' 项 / ' + staticBytes + ' bytes（< ' + staticLimit + ' bytes）\n')
	for (const { file, line, rule } of findings.values()) {
		process.stdout.write(file + ':' + line + ' [' + rule + '] ' + rules[rule] + '\n')
	}
	const counts = Object.keys(rules).map(rule => rule + '=' + [...findings.values()].filter(item => item.rule === rule).length)
	const status = findings.size ? '未通过' : '通过'
	process.stdout.write(status + ' · ' + findings.size + ' 项发现 · ' + counts.join(' ') + '\n')
	process.exitCode = findings.size ? 1 : 0
}

try {
	checkRepository()
} catch (error) {
	process.stderr.write('静态门禁运行失败（' + (error.code ?? error.name) + '）\n')
	process.exitCode = 2
}
