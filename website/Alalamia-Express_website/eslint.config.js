import js from '@eslint/js'
import ts from 'typescript-eslint'
export default [{ignores:['**/dist/**','.runtime/**']},js.configs.recommended,...ts.configs.recommended,{files:['**/*.mjs'],languageOptions:{globals:{process:'readonly',console:'readonly'}}}]
