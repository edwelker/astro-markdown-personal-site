# Website: Astro version

![CI](https://github.com/edwelker/astro-markdown-personal-site/actions/workflows/ci.yml/badge.svg)
[![codecov](https://codecov.io/gh/edwelker/astro-markdown-personal-site/graph/badge.svg)](https://codecov.io/gh/edwelker/astro-markdown-personal-site/)

This is the repository for my personal site, eddiewelker.com.

It uses the [Astro Micro](https://github.com/trevortylerlee/astro-micro) theme, as well as the [Inter](https://github.com/rsms/inter/) font. But I burned tailwind to the ground.

### History

1.  **WordPress (The Origin):** What I could do at the time, the exported from WP
2.  **Hugo (The Static Phase):** Templating was terrible because each had their own individual config format, so I couldn't switch templates easily.
3.  **Astro (The Final Form):** This current version is built on Astro. Standardized markdown schema and configuration.

---

## Info for me

**Frontmatter Note:** Always use double quotes for string values in frontmatter (e.g., `title: "My Title"`, `slug: "2023/01/01/my-slug"`). This is the most foolproof way to ensure special characters (like colons) don't break the YAML parsing.

**Exclude My Devices from Google Analytics:** Visit `https://eddiewelker.com/?notrack=1` once on any personal browser/device to persist `localStorage.ga_opt_out = "1"` and skip loading GA4 (`?notrack=0` re-enables tracking). Non-production hostnames (`localhost`, `.workers.dev`, `.pages.dev`) are always skipped automatically.
