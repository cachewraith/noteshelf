import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';
import { fileURLToPath } from 'node:url';

// The folder of this file. import.meta.dirname is untyped outside Node's own typings.
const rootDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(
	globalIgnores([
		'node_modules',
		'coverage',
		'main.js',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'scripts',
		'eslint.config.js',
		'vitest.config.ts',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
		'versions.json',
		'.prettierrc.json',
	]),
	{
		languageOptions: {
			globals: { ...globals.browser },
			parserOptions: {
				projectService: {
					allowDefaultProject: ['manifest.json'],
				},
				tsconfigRootDir: rootDir,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		files: ['src/**/*.ts', 'tests/**/*.ts'],
		rules: {
			'@typescript-eslint/no-explicit-any': 'error',
			// The declarative settings API needs Obsidian 1.13; NoteShelf supports 1.7.2 and later.
			'obsidianmd/settings-tab/prefer-setting-definitions': 'off',
			'@typescript-eslint/explicit-function-return-type': [
				'warn',
				{
					allowExpressions: true,
					allowTypedFunctionExpressions: true,
					allowHigherOrderFunctions: true,
				},
			],
		},
	},
	{
		// Test doubles for the Obsidian API intentionally mirror its loose signatures.
		files: ['tests/**/*.ts'],
		rules: {
			'@typescript-eslint/explicit-function-return-type': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/unbound-method': 'off',
			'obsidianmd/no-tfile-tfolder-cast': 'off',
		},
	},
	tseslint.configs.disableTypeChecked && {
		files: ['**/*.json'],
		...tseslint.configs.disableTypeChecked,
	},
);
