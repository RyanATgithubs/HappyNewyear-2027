# Salubong 2027 — Filipino New Year Firecracker Sandbox

A browser-native, realistic first-person WebGL2 game set at **11:55 PM on New Year's Eve (*Media Noche*)** inside a rain-dampened ~100m × 100m Filipino *barangay* and *eskinita* neighborhood.

- **Zero Sign-In / Zero Backend:** 100% static browser game ready for **Cloudflare Pages** (`public/_headers` included) and **GitHub Pages** (`.github/workflows/deploy-pages.yml` included).
- **6 Authentic Filipino Firecrackers (*Paputok* & *Pailaw*) + Off-Hand *Katol*:**
  1. **Kwitis (Sky Rocket)** — Launch from glass beer bottles (*bote*) or hand-launch high above tin roofs.
  2. **Baby Rocket & El Diablo** (`[R]` toggle) — Screaming bamboo whistlers that ricochet down alleys, plus quick-toss red *labintador* cylinders.
  3. **Bawang & Small Triangulo** (`[R]` toggle) — *Abaca*-twine garlic crackers that launch tin cans into the air and rattle nearby tree leaves, plus folded newspaper triangles.
  4. **Sinturon ni Hudas (Judas's Belt)** — Drag across wet concrete or hang vertically for 44 rapid-fire jumping crackers and a 4× *Bawang* finale.
  5. **Bocaue Fountain** — Multi-stage conical shower of bouncing titanium and emerald/crimson sparks.
  6. **Luces (Sparklers)** (`[R]` cycles Gold / Red / Green) — Handheld wire sparkler with realistic mid-air branching iron sparks and `[RMB]` pinwheel spin.
- **Procedural Moving Philippine Flora (`ProcThreeTree`):** *Saging* (`Banana`), *Niyog* (`Coconut Palm`), *Palmera* (`Golden Cane Palm`), *Mangga* (`Mango`), *Talisay* (`Indian Almond`), *Kawayan* (`Striped Bamboo`), *San Francisco* (`Croton`), *Gabi* (`Elephant Ear`), and wall-draped *Bogambilya* (`Bougainvillea`) reacting to explosion shockwaves!

## Run Locally

```bash
npm install
npm run dev
```

## Rebuild CC0 KTX2 Textures & Run Verification

```bash
npm run assets:build
npm test
npm run build
npm run verify:smoke
```

See [docs/design-spec.md](./docs/design-spec.md) and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for architecture budgets and CC0 / MIT attributions.
