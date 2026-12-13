@AGENTS.md

# Vintology: standing instructions for Claude

## Sole development agent

Claude is the sole development agent for this project.
- Do not delegate work to subagents, Copilot or external coding agents.
- Keep the phase checklist in [docs/AUDIT.md](docs/AUDIT.md) current.
- Report real blockers honestly.
- Get explicit approval before destructive database operations or production deployment changes.

## Desktop & mobile optimisation (release-blocking)

The full command is in [docs/RESPONSIVE.md](docs/RESPONSIVE.md) and binds every phase. In short:

1. **Viewports.** Verify every page you add or change at these widths: 320, 375, 768 (tablet), 1280 (laptop), 1920 (desktop) and 2560 (large desktop).
2. **Checks.** Look for horizontal overflow, overlapping or clipped elements, touch targets under 44 × 44 px, and unusable tables. Run `npm run check:browser -- --viewports`.
3. **Done means inspected.** A page isn't done until its mobile, tablet and desktop layouts are inspected and its workflow is exercised. Responsive CSS alone proves nothing.
4. **Standards.**
   - Accessibility: WCAG 2.2 AA.
   - Core Web Vitals targets: LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1. Never claim them without measurement.
5. **Mobile layouts.** Don't hide important features on mobile; reorganise them. Keep one brand (obsidian black, antique gold, warm white) on every screen.
6. **Release gate.** No phase ships without responsive verification.

Operational procedures (deploys, backups, rollback) are in [docs/RUNBOOK.md](docs/RUNBOOK.md).
