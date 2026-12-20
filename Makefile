# Shortcuts for the usual commands. Run `make` for the list.

SHELL := bash
.DEFAULT_GOAL := help

.PHONY: help dev web build bundle check \
	test test-ci test-watch test-rust coverage-rust \
	mcp-install mcp-build mcp-test mcp

help: ## Show this list
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z_-]+:.*## / {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)


dev: ## Full app: Angular dev server on :4200 + the Rust backend
	npm run tauri dev

web: ## Frontend only in the browser (backend calls fail gracefully)
	npm start

build: ## Build the frontend (dist/spritarium/browser)
	npm run build

bundle: ## Build the Linux packages (.deb, .rpm and .AppImage)
	npm run tauri build -- --bundles deb,rpm,appimage

check: ## Type-check the backend (cargo check)
	cd src-tauri && cargo check


test: test-ci test-rust mcp-test ## Run the frontend, backend, and MCP server tests once

test-ci: ## Frontend tests once, with coverage in coverage/spritarium/
	npm run test:ci

test-watch: ## Frontend tests in watch mode
	npm test

test-rust: ## Backend tests (cargo test --lib)
	cd src-tauri && cargo test --lib

coverage-rust: ## Backend coverage (needs `cargo install cargo-llvm-cov`)
	cd src-tauri && cargo llvm-cov --lib --summary-only

mcp-install: ## Install MCP server dependencies
	npm run mcp:install

mcp-build: ## Build the standalone MCP server (mcp-server/dist/)
	npm run mcp:build

mcp-test: ## Run MCP server unit & integration tests
	npm run mcp:test

mcp: ## Start the MCP server on stdio
	npm run mcp:start
