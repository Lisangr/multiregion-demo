# Multi-Region E-Commerce Infrastructure (RU / INT) 🌍

[![Multi-Region CI/CD](https://github.com/Lisangr/multiregion-demo/actions/workflows/ci.yml/badge.svg)](https://github.com/Lisangr/multiregion-demo/actions/workflows/ci.yml)

Демонстрационный продакшн-каркас и локальный PoC-стенд для разделения e-commerce платформы (PHP CMS + MySQL) на два региона под единым публичным доменом (`example.com`) — **Регион A (RU, PSP-A)** и **Регион B (INT, Stripe)** — с жёсткой изоляцией персональных данных (ПДн), но общими медиа, почтой и CI/CD.

> **Примечание по PoC:** Для быстрого локального запуска в `app/` поднят лёгкий mock-сервис на Node.js, эмулирующий поведение PHP/WooCommerce-бэкенда (работа с изолированной MySQL и идемпотентность вебхуков).

---

## 🏗 Архитектура решения

Система разделена на два полностью независимых изолированных контура за единой точкой входа (Cloudflare Edge).

```text
                [ Users (RU / INT / VPN) ]      [ PSP-A / Stripe (Webhooks) ]
                             │                                │
                             ▼                                ▼
                    [ Cloudflare Edge (DNS / WAF / Cache / Origin Rules) ]
                           /                                    \
        (GeoIP / cookie region_pin /                  (GeoIP / cookie region_pin /
         URI /wc-api/wc_psp_a*)                        URI /wc-api/wc_stripe*)
                         /                                        \
                        ▼                                          ▼
             ┌─────────────────────┐                    ┌─────────────────────┐
             │   RU CONTOUR (A)    │                    │   INT CONTOUR (B)   │
             │  - Nginx (mTLS)     │                    │  - Nginx (mTLS)     │
             │  - PHP / App        │                    │  - PHP / App        │
             │  - MySQL (RU-only)  │                    │  - MySQL (INT-only) │
             │  - S3 Backups A     │                    │  - S3 Backups B     │
             └─────────────────────┘                    └─────────────────────┘
                        \                                          /
                         \___ (Shared: Media S3 & Email, No PII) _/
                                      │                    │
                                      ▼                    ▼
                        [ Shared S3 / CDN ]      [ Shared Email Provider ]
                        (media.example.com)     (MX, SPF, DKIM, DMARC)
```

### Ключевые архитектурные особенности:
1. **Маршрутизация трафика и защита от VPN-флуктуаций:**
   * Первичный заход по GeoIP определяет регион и ставит лёгкую `cookie (region_pin)`, чтобы при включении пользователем VPN посреди чекаута корзина не сбросилась и юзер не перекинулся в другую БД.
2. **Платёжные вебхуки и подтверждение оплаты:**
   * Вебхуки (`/wc-api/wc_psp_a*`, `/wc-api/wc_stripe*`; в локальном PoC — `/ru/wc-api/webhook` и `/int/wc-api/webhook`) маршрутизируются **строго по URI**, а не по GeoIP.
   * **Возврат пользователя на сайт не считается подтверждением оплаты** — заказ переходит в статус «оплачен» только после асинхронного S2S-вебхука (с проверкой криптографической подписи HMAC/Stripe-Signature, методом `POST` и защитой от дублей по `event_id`).
3. **Защита периметра, кэш и WAF:**
   * Прямой доступ к origin-серверам заблокирован: открыты только IP Cloudflare + включён mTLS (**Authenticated Origin Pulls**). Базы, Redis и админка доступны только в приватной сети / за VPN.
   * Динамика (`/cart*`, `/checkout*`, `/my-account*`, `/wc-api/*`, сессионные cookie) жёстко исключена из кэша. Для `/wc-api/*` отключены JS-челленджи и капча WAF, чтобы не блокировать роботов PSP.
4. **Изоляция данных (Data Residency):**
   * Базы данных (`shop_ru` и `shop_int`) физически изолированы в разных закрытых сетях. Данные клиентов одного региона не попадают в другой.
5. **Общие медиа и почта:**
   * **Медиа:** Статика товаров (без ПДн) хранится в одном S3-совместимом бакете и раздаётся через общий CDN (`media.example.com`).
   * **Почта:** Единый email-провайдер с общими DNS-записями для `example.com` (`MX`, `SPF`, `DKIM`, `DMARC`), но разными API-ключами/суб-аккаунтами в контурах A и B для раздельного контроля доставки.

---

## 📂 Структура репозитория

```text
multiregion-demo/
├── .gitlab-ci.yml              # CI/CD пайплайн (Тесты ➔ Сборка ➔ Деплой по регионам)
├── docker-compose.yml          # Локальный стенд (Роутер + 2 контура + изолированные БД)
├── router/                     # Edge-роутер (Nginx, имитация маршрутизации Cloudflare)
├── app/                        # Исходный код PoC-приложения (API, вебхуки, идемпотентность)
├── tests/                      # Автотесты (test_smoke.py, webhook_test.sh)
└── ansible/                    # Управление конфигурацией серверов (инвентарь создаётся в CI)
    ├── playbooks/              # Сценарии деплоя (deploy.yml)
    └── roles/                  # Роли и шаблоны (docker-compose.prod.yml.j2)
```

---

## 🚀 Быстрый старт (Локальный запуск)

Для проверки изоляции контуров, маршрутизации и идемпотентности вебхуков:

1. Убедитесь, что установлены **Docker**, **Docker Compose** и **Python 3** (`pip install requests` для тестов).
2. Поднимите стенд:
   ```bash
   docker compose up -d --build
   ```
3. Проверьте маршрутизацию по контурам:
   ```bash
   curl http://localhost:8080/ru/
   curl http://localhost:8080/int/
   ```
4. Запустите сквозные автотесты (проверка обоих контуров и защита от дублирующегося вебхука в MySQL):
   ```bash
   python -m unittest discover -s tests/ -v
   ```
   *(На Linux/macOS/Git Bash дополнительно доступен скрипт `bash tests/webhook_test.sh`.)*

---

## ⚙️ CI/CD и Безопасность (Enterprise-подход)

* **Единый артефакт:** GitLab CI собирает единый immutable Docker-образ приложения (`shop-app:$CI_COMMIT_SHA`) и пушит его в приватный Registry.
* **Безопасность секретов:** В репозитории нет боевых IP-адресов, ключей PSP и паролей БД. Инвентарники Ansible генерируются **динамически на лету** в пайплайне из защищённых переменных GitLab CI (`$RU_PROD_IP`, `$INT_PROD_IP`).
* **Раздельный деплой:** Ansible выкатывает релиз в каждый регион независимо с изолированными SSH-ключами (`$RU_SSH_PRIVATE_KEY` и `$INT_SSH_PRIVATE_KEY`).
* **Контроль качества:** В пайплайн встроены автотесты (`tests/test_smoke.py`); в продакшн-контуре перед обновлением контейнера выполняется pre-deploy дамп БД и post-deploy smoke-проверка.

---

## 🛡️ Отказоустойчивость, Наблюдаемость и Масштабирование

* **Производительность CMS:** Включён **HPOS** (выделенные таблицы заказов вместо `wp_postmeta`), `wp-cron` переведён на системный cron, для объектов и сессий используется **Redis**.
* **Логирование без ПДн:** В централизованном сборе логов (Loki/Graylog) настроен маскинг (Redaction), вырезающий email и телефоны на лету; для расследования платёжных инцидентов логируются технические поля (`cf_ray_id`, `psp_event_id`, `order_id`, `signature_valid`, `outcome`, `latency_ms`).
* **Бэкапы и DR:** Региональные дампы БД (`mysqldump --single-transaction`) шифруются на лету (AES-256) и складываются в раздельные S3-бакеты каждой юрисдикции с `Object Lock` и регулярным автотестом восстановления на sandbox.
* **Масштабирование (x5–x10):** Вынос MySQL в Managed DB (с Read Replica), вынос Redis под общие сессии (stateless веб-ноды за балансировщиком) и перенос пост-платежных задач (CRM, письма) в асинхронные очереди воркеров.
