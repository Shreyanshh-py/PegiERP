# PEGIERP — DESIGN.md

Visual system specification for the PEGIERP platform and landing experience.

---

## 1. Visual Direction
**Bright Editorial Product Canvas** inspired by clean developer & data-science platforms: generous pure-white breathing room, near-black ink pill actions, calm hairline borders, and warm signal accents—zero dark-purple AI gradients, zero graph-paper background grids, zero nested-card clutter, and zero decorative icon tiles above headings.

---

## 2. Color Tokens

### Light Mode (Default)
| Token | Hex | Role |
|---|---|---|
| `--background` | `#FFFFFF` | Primary page canvas |
| `--card` | `#FFFFFF` | Elevated card & popover surface |
| `--muted` | `#F8F9FA` | Subtle table header, secondary surface |
| `--foreground` | `#202124` | Primary headings & ink |
| `--muted-foreground` | `#5F6368` | Body copy, descriptions, secondary labels |
| `--border` | `#DADCE0` | Hairline 1px borders & dividers |
| `--primary` | `#202124` | Primary pill CTA background (`#FFFFFF` text) |
| `--accent-cyan` | `#20BEFF` | Operational metric & blueprint highlight |
| `--accent-amber` | `#F9AB00` | Secondary capacity/warning bar & visual warmth |
| `--accent-emerald` | `#188038` | Validated / healthy stock indicator |

### Dark Mode
| Token | Hex | Role |
|---|---|---|
| `--background` | `#0F1115` | Primary dark canvas |
| `--card` | `#161920` | Card surface |
| `--muted` | `#1D212A` | Subtle fill |
| `--foreground` | `#F1F3F4` | Primary text |
| `--muted-foreground` | `#9AA0A6` | Secondary copy |
| `--border` | `#2A2F3A` | Hairline border |
| `--primary` | `#F1F3F4` | Primary pill CTA (`#0F1115` text) |

---

## 3. Typography
- **Primary Sans:** `DM Sans` (`--font-dm-sans`) — clean geometric readability; tight `-0.03em` tracking on display headings (`500`/`600`/`700` weight).
- **Monospace:** `JetBrains Mono` (`--font-jetbrains-mono`) — reserved for `tabular-nums` currency/quantities, SKUs, subdomains, and `ErpConfig` JSON blueprints.
- **Line Length & Case:** Body prose capped at `56ch`–`65ch`. Sentence case on all headings and labels—no tracked-out ALL-CAPS eyebrows above every section.

---

## 4. Shape & Surface Rules
- **Buttons & Filter Pills:** `rounded-full` (`9999px`)
- **Feature Cards & Panels:** `rounded-2xl` (`16px`), `1px solid var(--border)`, no drop shadows at rest
- **Inputs & Code Blocks:** `rounded-lg` (`8px`)
- **Card Interior Rule:** Max 1 card depth. Never nest bordered cards inside bordered cards inside bordered cards; use spacing and hairline `border-t` dividers instead.

---

## 5. Free Trial & Conversion Standard
- **Primary CTA Label (consistent sitewide):** `Start free trial`
- **Free Trial Terms:** 14-day full-access trial (AI ERP generation + all 7 core modules, no credit card required).
