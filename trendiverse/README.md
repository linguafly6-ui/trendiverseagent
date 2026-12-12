# Trendiverse

Sitio de marca + blog de IA + página de precios. Construido con **Astro** (HTML estático, ideal para SEO) y desplegable en **Cloudflare Pages**.

## Estructura

```
src/
  layouts/Base.astro        Layout con SEO, Open Graph y navegación
  components/Logo.astro     Marca Trendiverse
  components/PostCard.astro Tarjeta de artículo
  pages/index.astro         Landing
  pages/blog/index.astro    Listado del blog
  pages/blog/[...slug].astro Artículo
  pages/precios.astro       Planes
  pages/legal/*.astro       Privacidad y términos
  content/blog/*.md         Artículos (Markdown)
  styles/global.css         Sistema de diseño
```

## Desarrollo

```sh
npm install
npm run dev
```

Abre `http://localhost:4321`.

## Publicar un artículo

Crea un archivo en `src/content/blog/mi-articulo.md`:

```md
---
title: "Título del artículo"
description: "Resumen de una frase, el que sale en Google."
date: 2026-12-01
tag: "Fundamentos"
readingTime: 6
---

Contenido en Markdown...
```

El slug se toma del nombre del archivo. Aparece automáticamente en `/blog` y en la portada.

## Desplegar

Primera vez:

```sh
npm run build
npx wrangler pages project create trendiverse
npx wrangler pages deploy dist --project-name=trendiverse
```

Siguientes:

```sh
npm run deploy
```

## Conectar el dominio

1. En Cloudflare Pages → proyecto `trendiverse` → **Custom domains**
2. Añade `trendiverse.org` y `www.trendiverse.org`
3. El dominio debe estar activo en la cuenta (nameservers `vivienne` / `yichun`)

## Dónde va el producto

El asistente vive en un Worker aparte, en `app.trendiverse.org`. Este sitio solo lo presenta y enlaza.

## Antes de publicar

- [ ] Rellenar los datos fiscales en `/legal/privacidad` y `/legal/terminos`
- [ ] Revisar los precios en `src/pages/precios.astro`
- [ ] Cambiar los enlaces `app.trendiverse.org` por la URL real del Worker
- [ ] Añadir analítica (Cloudflare Web Analytics es gratis y sin cookies)
