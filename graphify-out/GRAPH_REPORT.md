# Graph Report - MajraAI  (2026-09-29)

## Corpus Check
- Corpus is ~36,102 words - fits in a single context window. You may not need a graph.

## Summary
- 28 nodes · 45 edges · 8 communities (6 shown, 2 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- MCP Contrast Setup
- Contrast Checking Setup
- Parsing and Validation
- MCP Contrast Logic
- Color Math
- MCP Main Execution
- Reference Parsing
- Self Testing

## God Nodes (most connected - your core abstractions)
1. `selftest()` - 6 edges
2. `main()` - 5 edges
3. `parse_pairing()` - 4 edges
4. `contrast_ratio()` - 4 edges
5. `main()` - 4 edges
6. `parse_hex()` - 3 edges
7. `luminance()` - 3 edges
8. `parse_reference_rows()` - 3 edges
9. `relative_luminance()` - 3 edges
10. `contrast_ratio()` - 3 edges

## Surprising Connections (you probably didn't know these)
- `selftest()` --calls--> `parse_pairing()`  [EXTRACTED]
  .agents/skills/antislop-human/contrast-check.py → .agents/skills/antislop-human/contrast-check.py  _Bridges community 2 → community 7_
- `main()` --calls--> `contrast_ratio()`  [EXTRACTED]
  .agents/skills/antislop-human/contrast-check.py → .agents/skills/antislop-human/contrast-check.py  _Bridges community 4 → community 2_
- `selftest()` --calls--> `contrast_ratio()`  [EXTRACTED]
  .agents/skills/antislop-human/contrast-check.py → .agents/skills/antislop-human/contrast-check.py  _Bridges community 4 → community 7_
- `selftest()` --calls--> `parse_reference_rows()`  [EXTRACTED]
  .agents/skills/antislop-human/contrast-check.py → .agents/skills/antislop-human/contrast-check.py  _Bridges community 6 → community 7_
- `main()` --calls--> `check_contrast()`  [EXTRACTED]
  .agents/skills/antislop-human/contrast-mcp.py → .agents/skills/antislop-human/contrast-mcp.py  _Bridges community 3 → community 5_

## Import Cycles
- None detected.

## Communities (8 total, 2 thin omitted)

### Community 0 - "MCP Contrast Setup"
Cohesion: 0.40
Nodes (5): Minimal MCP stdio server exposing the antislop contrast checker as a tool. All…, _reply(), _send(), json, sys

### Community 1 - "Contrast Checking Setup"
Cohesion: 0.50
Nodes (3): WCAG 2.x contrast checker, home of the antislop-human contrast checker. Usage:…, os, re

### Community 2 - "Parsing and Validation"
Cohesion: 0.50
Nodes (4): main(), parse_hex(), parse_pairing(), Turn 'White on #333333' or '#555555 on black' into two RGB tuples.

### Community 3 - "MCP Contrast Logic"
Cohesion: 0.50
Nodes (4): _channel(), check_contrast(), contrast_ratio(), relative_luminance()

### Community 4 - "Color Math"
Cohesion: 0.67
Nodes (3): contrast_ratio(), linearize(), luminance()

### Community 5 - "MCP Main Execution"
Cohesion: 0.67
Nodes (3): _error(), main(), _text()

## Knowledge Gaps
- **2 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `parse_pairing()` connect `Parsing and Validation` to `Contrast Checking Setup`, `Self Testing`?**
  _High betweenness centrality (0.075) - this node is a cross-community bridge._
- **Why does `parse_reference_rows()` connect `Reference Parsing` to `Contrast Checking Setup`, `Self Testing`?**
  _High betweenness centrality (0.074) - this node is a cross-community bridge._
- **Why does `selftest()` connect `Self Testing` to `Contrast Checking Setup`, `Parsing and Validation`, `Color Math`, `Reference Parsing`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._