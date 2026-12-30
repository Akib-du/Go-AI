# Go AI

An Android-first local AI assistant built on the PocketPal React Native architecture.

## Direction
- React Native + TypeScript UI.
- Local GGUF inference through `llama.rn` (llama.cpp).
- Agent/tool orchestration inspired by PocketPal's AgentRunner and TalentRegistry.
- Configurable web search with user-visible consent.
- Academic document generation for PDF, DOCX, PPTX and XLSX, with English and Bengali typography.

## Current status
This repository is an early scaffold. The initial UI and Brave Search service are present; local model loading, tool-loop integration, document export engines, Android native project files and release packaging are not yet complete. Do not treat this scaffold as a release APK.

## Web search
The first provider adapter is Brave Search. Add an API key in Settings. Search queries are sent to Brave only when the user enables web search and submits a query. Never bundle API keys in source code.

## Document generation target
Exports should use a restrained academic style: A4 page geometry, clear heading hierarchy, consistent spacing, readable tables, page numbers, source/reference sections, and Noto Sans Bengali fallback for Bangla text. Markdown markers must be converted to actual formatting, not printed as raw characters.

## Development
Requires Node.js 22+, Android Studio, Android SDK/NDK and Yarn or npm. The native Android project and CI build workflow still need to be generated and validated.
