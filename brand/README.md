# Marca PuntoLab — «Teselas»

Logo elegido por el propietario el 5 de diciembre de 2026.

**Concepto:** dos módulos cuadrados que se cruzan en diagonal (dos pistas, dos equipos) y crean un espacio común en turquesa: el punto de encuentro entre jugadores, clubes y competiciones. No es exclusivo del pádel, así que sirve para futuros deportes.

## Archivos

Las letras de los SVG están convertidas en trazos, así que se ven igual en cualquier ordenador aunque no tenga la fuente instalada.

| Archivo | Uso |
|---|---|
| `svg/playnex-horizontal-color.svg` | Logo principal sobre fondos claros |
| `svg/playnex-horizontal-negativo.svg` | Sobre petróleo o fotos oscuras |
| `svg/playnex-vertical-*.svg` | Cuando el espacio es más alto que ancho (carteles, camisetas) |
| `svg/playnex-simbolo-*.svg` | Solo el símbolo: avatar de redes, sellos, espacios pequeños |
| `svg/playnex-icono-app.svg` | Icono de la app (con esquinas redondeadas) |
| `svg/playnex-icono-app-cuadrado.svg` | Icono para tiendas que redondean solas (App Store, Google Play) |
| `svg/favicon.svg` | Pestaña del navegador (trazos más gruesos para tamaños pequeños) |
| `*-mono-*` | Un solo color: grabados, bordados, sellos, fax, prensa |
| `png/` | Las mismas piezas en PNG transparente (600 px y 2000 px de ancho; iconos 16–1024 px) |

## Colores

| Nombre | HEX | RGB | Uso |
|---|---|---|---|
| Azul petróleo | `#0D4C5A` | 13, 76, 90 | Color principal: logo, botones, cabeceras |
| Turquesa | `#2BD4C4` | 43, 212, 196 | Acento: núcleo del símbolo, botones destacados, sobre fondos oscuros |
| Turquesa oscuro | `#0E9E92` | 14, 158, 146 | Acento sobre blanco en gráficos, iconos y núcleo del logo (no para texto pequeño: para texto usa petróleo) |
| Bruma | `#E8F3F2` | 232, 243, 242 | Fondos suaves |
| Tinta | `#0A1F24` | 10, 31, 36 | Texto principal y versión monocroma negra |
| Blanco | `#FFFFFF` | 255, 255, 255 | Fondos y logo en negativo |

## Tipografía

**Outfit** (gratuita, licencia SIL Open Font License): SemiBold 600 en el logotipo con espaciado +8 %; Black 900 en titulares; Regular 400 y Medium 500 en textos. La web la sirve desde sus propios archivos (`apps/web/app/fonts`).

## Reglas básicas

- **Espacio de respeto:** deja alrededor del logo, como mínimo, el tamaño del núcleo turquesa × 2 (una quinta parte de la altura del símbolo).
- **Tamaño mínimo:** logo horizontal 100 px (25 mm) de ancho; símbolo 16 px (5 mm).
- **No:** cambiar colores fuera de la paleta, estirar o girar el logo, añadir sombras o contornos, separar el símbolo del nombre con otra distancia, poner el logo a color sobre fotos con mucho ruido (usa el negativo).

## Regenerar

`python3 brand/generar_kit.py` (necesita `fontTools`, `rsvg-convert` y el archivo `Outfit-SemiBold.ttf`).
