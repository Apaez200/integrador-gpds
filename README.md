# Proyecto Integrador · Gestión del Proceso de Desarrollo de Software

Monorepo con 3 aplicaciones (backend + frontend PWA + MySQL) desplegadas en **un solo EC2** con Docker, Jenkins y un único reverse proxy HTTPS.

| Proyecto | Carpeta | Roles | Prod | Test |
|---|---|---|---|---|
| StockPyme (inventario) | `app1-inventario` | SuperAdmin, Empleado | `/front-1/` · `/api-1/` | `/test/front-1/` · `/test/api-1/` |
| CitaFácil (citas) | `app2-citas` | SuperAdmin, Cliente | `/front-2/` · `/api-2/` | `/test/front-2/` · `/test/api-2/` |
| LibroLoop (préstamos) | `app3-biblioteca` | SuperAdmin, Lector | `/front-3/` · `/api-3/` | `/test/front-3/` · `/test/api-3/` |

## Arquitectura

```
DuckDNS ─► EC2 ─┬─ 22 SSH · 8080 Jenkins (host)
                ├─ 80/443 ─► nginx (proxy inverso) ─► front-N / api-N   (contenedores, sin puertos publicados)
                └─ 3306 ───► MySQL 8 (un contenedor, 6 bases: app{1,2,3}_{prod,test})
certbot ─► fullchain.pem / privkey.pem ─► nginx
```

* Una red Docker aislada por app y ambiente (`app1_prod_net`, `app1_test_net`, ...). Solo el proxy y MySQL se unen a todas.
* Cada base tiene su propio usuario y contraseña. Test y prod son bases distintas.
* Un solo `infra/nginx/default.conf` sirve las 3 apps y los 2 ambientes con un solo certificado.

## Flujo de ramas

`main` (carga inicial, no se toca) → `develop` → *PR* → `test` → *PR* → `prod`.

* Todo el desarrollo sale de `develop` en ramas `feature/*`, `fix/*`, `chore/*`, y vuelve con PR.
* Commits con [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `chore:`, `docs:`, `ci:`.
* Jenkins (multibranch, un job por proyecto) solo construye `test` y `prod`; un webhook de GitHub dispara el escaneo.

## Estructura

```
app1-inventario/ app2-citas/ app3-biblioteca/   # backend/ frontend/ Dockerfile(s) docker-compose.yml Jenkinsfile .env.example
infra/                                          # compose compartido (MySQL, nginx, certbot), scripts, init de Jenkins
tools/                                          # generador de proyectos y de secretos
docs/                                           # guía y presentación
```

## Seguridad

JWT (8 h) + bcrypt, validación de entrada con express-validator, control de roles en cada ruta, rate limit en login/registro, helmet, usuarios desactivables.
Las variables de entorno y el token de GitHub viven en **Jenkins Credentials** (Secret file por app/ambiente); nunca en el repo.

## Despliegue

Ver `docs/GUIA.md`.
