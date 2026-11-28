# KUDI 30-Second Launch Film — Production Bible & Shot List

## 1. Brand System & Visual Specifications

| Spec | Value |
|---|---|
| **Brand Palette (Flat Only — Zero Gradients, Zero Glow)** | Emerald Primary `#00A86B` · Warm Amber `#F59E0B` · Deep Navy `#0B132B` · Pure White `#FFFFFF` · Alabaster `#F8FAFC` |
| **Typeface** | `Inter` (Bold `700` for display headlines, Medium `500` for UI labels & metadata) + `tabular-nums` for all financial figures |
| **Typography Rules** | Display: `700`, tight tracking (`-0.035em`), leading `1.02` · Labels: `500`, uppercase tracking `+0.08em` |
| **Primary Entrance Easing** | `cubic-bezier(0.22, 1, 0.36, 1)` (analytical spring-out / quintic deceleration — never linear) |
| **Exit Easing** | `cubic-bezier(0.4, 0, 1, 1)` (`ease-in`) |
| **Stagger Rhythm** | `50ms`–`75ms` between related elements; hero element always moves first |
| **Transitions** | 100% match-cuts on shared geometric shapes (bars, arcs, circles) or flat color fields — zero cross-dissolves, zero wipes, zero zoom spam |
| **Consistent Example Data** | Deposit: `$1,240.50 USDC` · Live Rate: `₦1,585.50 / USDC` · Float: `₦1,966,812.75 NGN` · Transfer: `₦71,347.50` to **GTBank** |
| **Master Format Spec** | `3840×2160 @ 60fps` (`16:9`) & Re-Framed `2160×3840 @ 60fps` (`9:16`) · Sandbox renders at `1920×1080 @ 30fps` & `1080×1920 @ 30fps` (scalable via `WIDTH/HEIGHT/FPS` env vars) |
| **Tempo & Audio Sync** | `108 BPM` (`0.5556s / beat`, `2.222s / bar`) · Separate 48kHz 16-bit Stereo WAV stem (`kudi-launch-audio-stem.wav`) |

---

## 2. Shot List Table (30.00s Master Timeline)

| Shot | Timecode | Duration | Flat BG Color | Visual Action & Choreography | Motion / Transition Rule | Sound Design Cue |
|---|---|---|---|---|---|---|
| **01 · Symbol Build** | `00.00s – 03.00s` | `3.00s` | Deep Navy `#0B132B` | The 3 pure geometric parts of the KUDI symbol (Navy-framed White vertical bar, Emerald quarter-circle, Warm Amber lower capsule) slide from off-axis coordinates, snap into lock with subtle `1.04` overshoot, and settle dead-center. | `cubic-bezier(0.22, 1, 0.36, 1)`, `60ms` stagger (vertical bar → upper arc → lower capsule). | Soft low whoosh (`0.15s`), 3 crisp percussive snap-taps (`0.55s, 0.70s, 0.85s`), optimistic rising 4-note logo sting (`1.10s`). |
| **02 · Hook (Kinetic Type)** | `03.00s – 07.00s` | `4.00s` | Beat 1: Emerald `#00A86B`<br>Beat 2: Warm Amber `#F59E0B`<br>Beat 3: Deep Navy `#0B132B` | Bold kinetic display headlines one beat at a time: **"Your dollars."** (`3.0–4.3s`) → **"Your naira."** (`4.3–5.6s`) → **"Zero waiting."** (`5.6–7.0s`). The symbol's geometric primitives expand into color fields and morph back into the emblem anchor. | Hard match-cut on expanding Emerald circle (`3.0s`), Amber capsule (`4.3s`), Navy bar (`5.6s`). Zero cross-dissolves. | 108 BPM minimal groove enters (`3.00s`); punchy beat-aligned sub-whoosh on each color cut (`3.00s, 4.33s, 5.66s`). |
| **03 · Deposit & Live Float** | `07.00s – 13.00s` | `6.00s` | Alabaster `#F8FAFC` | Floating matte phone rises in with real KUDI Home screen (`dark-home.png`). Tabular counter animates `$0.00 → $1,240.50 USDC`, live rate badge ticks `₦1,585.50`, and Naira equivalent updates to `₦1,966,812.75 NGN`. Slow, steady dolly push-in (`scale 1.00 → 1.045`). | Entrance `cubic-bezier(0.22, 1, 0.36, 1)`; smooth continuous dolly; `60ms` stagger on HUD pills. | Soft rise whoosh (`7.00s`), subtle tabular tick pulses (`8.2s–10.5s`), warm confirmation chime when `$1,240.50` settles (`10.8s`). Music bed lightly ducked. |
| **04 · Convert & Instant Send** | `13.00s – 19.00s` | `6.00s` | Deep Navy `#0B132B` → Emerald `#00A86B` | Symbol's Emerald & Amber shapes fly out as a clean geometric flow line (`$ → ₦`), match-cutting into the real Bank Picker (`light-bank-picker.png`). Animated tap ripple selects **GTBank** (`15.2s`), match-cutting to a crisp flat Emerald confirmation card: **"Sent instantly · ₦71,347.50 to GTBank"** with animated geometric checkmark (`16.4s–19.0s`). | Shared-shape match-cut (`13.0s`), tap scale `0.94 → 1.0`, check stroke draw `cubic-bezier(0.22, 1, 0.36, 1)`. | Flowing transition whoosh (`13.00s`), crisp UI tap (`15.20s`), clean double-tap + bright instant-payout confirmation chime (`16.40s`). |
| **05 · Flexibility (3 Themes · 3 Chains)** | `19.00s – 25.00s` | `6.00s` | Beat A (`19–21s`): Alabaster `#F8FAFC`<br>Beat B (`21–23s`): Emerald `#00A86B`<br>Beat C (`23–25s`): Deep Navy `#0B132B` | Three crisp 2.0s beats showcasing real app themes & supported chains: **Light Mode · Solana USDC** (`light-home.png`), **Emerald Dark · Monad AUSD** (`theme-emerald-dark-home.png`), **Indigo Light · NGN NIP Rails** (`theme-indigo-light-home.png`). Shared geometric circles/bars sweep across as match-cuts between beats. | Strict 2.0s match-cuts on geometric primitives; `50ms` label stagger. | Beat-locked whooshes at `19.00s, 21.00s, 23.00s`; soft UI tap accents on each theme pill; subtle harmonic riser starting at `23.50s`. |
| **06 · Outro & Hold** | `25.00s – 30.00s` | `5.00s` | Deep Navy `#0B132B` | Phone recedes (`ease-in`, `25.0–25.7s`). KUDI symbol returns large & centered (`25.7–26.8s`), followed by **"Hold dollars. Spend naira."**, **"Download KUDI"**, and clean iOS App Store + Google Play badges (`26.8–28.5s`). **Last 1.5s (`28.50s – 30.00s`) held 100% still.** | Exit `ease-in`; lockup entrance `cubic-bezier(0.22, 1, 0.36, 1)`, `70ms` stagger; zero motion after `28.50s`. | Riser peaks into `25.50s`, warm final logo sting resolves on tonic chord (`26.20s`), clean natural reverb tail fades out by `29.50s`. |

---

## 3. Per-Concept Folder Structure & H.264 MP4 Export

Each concept has its own self-contained folder under `brand-studio/motion-video-v2/`:
- `concept-1/` — Concept 01 (Flowing Arcs): `kudi-launch-16x9.webm`, `kudi-launch-9x16.webm`, `kudi-launch-audio-stem.wav`, and 9 keyframes
- `concept-2/` — Concept 02 (Disc Cutout): `kudi-launch-16x9.webm`, `kudi-launch-9x16.webm`, `kudi-launch-audio-stem.wav`, and 9 keyframes
- `concept-3/` — Concept 03 (Interlocking K): `kudi-launch-16x9.webm`, `kudi-launch-9x16.webm`, `kudi-launch-audio-stem.wav`, and 9 keyframes

To mux any concept (`c=1`, `2`, or `3`) with the audio stem into H.264 `.mp4` masters (or re-render native 4K 60fps on a workstation):

```bash
# Mux 16:9 & 9:16 + audio stem into H.264 MP4 for all 3 concepts
for c in 1 2 3; do
  for a in 16x9 9x16; do
    ffmpeg -i brand-studio/motion-video-v2/concept-${c}/kudi-launch-${a}.webm \
      -i brand-studio/motion-video-v2/concept-${c}/kudi-launch-audio-stem.wav \
      -c:v libx264 -pix_fmt yuv420p -crf 17 -movflags +faststart \
      -c:a aac -b:a 320k -shortest \
      brand-studio/motion-video-v2/concept-${c}/kudi-launch-${a}.mp4
  done
done

# Optional: Re-render native 4K 60fps master on a workstation
CONCEPT=3 WIDTH=3840 HEIGHT=2160 FPS=60 ASPECT=16x9 node brand-studio/motion-video-v2/render-launch-film.mjs
CONCEPT=3 WIDTH=2160 HEIGHT=3840 FPS=60 ASPECT=9x16 node brand-studio/motion-video-v2/render-launch-film.mjs
```

