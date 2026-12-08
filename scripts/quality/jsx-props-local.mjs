// Optional Setup 01 check for the React rule underlying Sonar S6747.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const [toolDirectory, ...files] = process.argv.slice(2)
if (!toolDirectory || files.length === 0) {
  console.error('Usage: node scripts/quality/jsx-props-local.mjs <tool-directory> <changed.jsx|changed.tsx> ...')
  process.exit(2)
}

const require = createRequire(resolve(toolDirectory, 'package.json'))
const { ESLint } = require('eslint')
const react = require('eslint-plugin-react')
const parser = require('@typescript-eslint/parser')
const { version } = createRequire(import.meta.url)('react/package.json')
const lint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [{
    files: ['**/*.{jsx,tsx}'],
    languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    settings: { react: { version } },
    plugins: { react },
    rules: { 'react/no-unknown-property': 'error' },
  }],
})

const results = await lint.lintFiles(files)
const output = (await lint.loadFormatter('stylish')).format(results)
if (output) console.error(output)
if (results.length !== files.length || results.some(result => result.errorCount || result.warningCount)) {
  process.exitCode = 1
} else {
  console.log(`Local JSX prop preflight passed for ${results.length} file(s).`)
}
