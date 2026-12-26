# b_chat

Приватный мессенджер с end-to-end шифрованием. Комнаты создаются из seed-фразы — никакой регистрации, сервер никогда не видит открытый текст.

## Стек

- **Backend:** Bun + Elysia + WebSocket
- **Frontend:** Preact + Preact Signals + Tailwind/DaisyUI
- **Криптография:** HKDF (SHA-256), HMAC-SHA256, AES-256-GCM, BIP39

## Как это работает

```mermaid
sequenceDiagram
    participant Alice as Alice (Создатель)
    participant BrowserA as Браузер Alice
    participant Server as Elysia Server
    participant BrowserB as Браузер Bob
    participant Bob as Bob (Участник)

    Note over Alice,Bob: 1. Создание комнаты

    Alice->>BrowserA: Вводит имя + генерирует seed-фразу
    BrowserA->>BrowserA: HKDF(seed, "room_id") → roomId
    BrowserA->>BrowserA: HKDF(seed, "auth_key") → authKey
    BrowserA->>Server: POST /api/room { roomId, authKey }
    Server->>Server: Сохраняет Room { authKey, connections }
    Server-->>BrowserA: { ok: true }
    BrowserA->>BrowserA: Redirect → /chat?id={roomId}

    Note over Alice,Bob: 2. Подключение Alice по WebSocket

    BrowserA->>Server: WS /api/chat?id={roomId}
    Server->>Server: Генерирует nonce (32 байта)
    Server-->>BrowserA: { type: "challenge", nonce }
    BrowserA->>BrowserA: proof = HMAC-SHA256(authKey, nonce)
    BrowserA->>Server: { type: "challenge_response", proof }
    Server->>Server: Timing-safe сравнение proof
    Server-->>BrowserA: { type: "authenticated" }
    Note over BrowserA: Соединение установлено ✓

    Note over Alice,Bob: 3. Bob присоединяется (та же seed-фраза)

    Bob->>BrowserB: Вводит имя + вставляет seed-фразу
    BrowserB->>BrowserB: HKDF(seed, "room_id") → тот же roomId
    BrowserB->>BrowserB: Redirect → /chat?id={roomId}
    BrowserB->>Server: WS /api/chat?id={roomId}
    Server-->>BrowserB: { type: "challenge", nonce }
    BrowserB->>BrowserB: proof = HMAC-SHA256(authKey, nonce)
    BrowserB->>Server: { type: "challenge_response", proof }
    Server->>Server: Timing-safe сравнение proof
    Server-->>BrowserB: { type: "authenticated" }
    Note over BrowserB: Соединение установлено ✓

    Note over Alice,Bob: 4. Обмен сообщениями (E2E шифрование)

    Alice->>BrowserA: Пишет "Привет!"
    BrowserA->>BrowserA: AES-256-GCM encrypt(seed, "Привет!")
    BrowserA->>Server: { type: "message", name: "Alice", text: encrypted }
    Server->>BrowserB: Broadcast → { type: "message", name: "Alice", text: encrypted, ts }
    BrowserB->>BrowserB: AES-256-GCM decrypt(seed, encrypted)
    BrowserB->>Bob: Показывает "Alice: Привет!"

    Bob->>BrowserB: Пишет "Здравствуй!"
    BrowserB->>BrowserB: AES-256-GCM encrypt(seed, "Здравствуй!")
    BrowserB->>Server: { type: "message", name: "Bob", text: encrypted }
    Server->>BrowserA: Broadcast → { type: "message", name: "Bob", text: encrypted, ts }
    BrowserA->>BrowserA: AES-256-GCM decrypt(seed, encrypted)
    BrowserA->>Alice: Показывает "Bob: Здравствуй!"

    Note over Alice,Bob: 5. Отключение и очистка

    Alice->>BrowserA: Закрывает вкладку
    BrowserA->>Server: WS close
    Server->>Server: Удаляет connection Alice
    Bob->>BrowserB: Закрывает вкладку
    BrowserB->>Server: WS close
    Server->>Server: Комната пуста → удаляет Room
```
## Голосовые звонки

Оба участника должны держать чат открытым. Приглашения, SDP и ICE проходят через существующий WebSocket в зашифрованном виде. WebRTC передаёт аудио напрямую или через TURN. Участники с общей seed-фразой доверяют коду сайта и могут определять сетевой адрес друг друга при прямом соединении.

Браузер запрашивает настройки ICE после согласия на звонок. Backend выдаёт их только авторизованным соединениям. Пароль TURN действует два часа, конфигурация переиспользуется тем же WebSocket до 30 минут. Звонок ограничен одним часом, поэтому обновление действующей TURN-сессии не требуется. Без настроек TURN и STUN WebRTC использует локальные ICE-кандидаты.

### Локальный coturn

Для разработки запускайте coturn в отдельном контейнере и backend на хосте. В одном терминале выполните команды из корня проекта.

```sh
export TURN_SHARED_SECRET="$(openssl rand -hex 32)"
export RTC_STUN_URLS="stun:127.0.0.1:3478"
export RTC_TURN_URLS="turn:127.0.0.1:3478?transport=udp,turn:127.0.0.1:3478?transport=tcp"
export RTC_ICE_TRANSPORT_POLICY=relay
podman compose up -d coturn
bun run dev
```

С Docker используйте `docker compose` вместо `podman compose`. Откройте один чат в двух профилях браузера на адресе, который напечатает Vite. В этом сценарии оба браузера используют один локальный TURN-сервер. Его порт опубликован только на loopback, а два TURN relay-кандидата обмениваются пакетами внутри сети контейнера. После проверки верните `RTC_ICE_TRANSPORT_POLICY=all` и перезапустите backend. Остановить контейнер можно командой `podman compose down`.

Для проверки маршрута откройте `chrome://webrtc-internals` перед звонком. В статистике соединения найдите `transport.selectedCandidatePairId`, затем по `localCandidateId` проверьте `candidateType=relay`. Счётчики `packetsSent` у `outbound-rtp` и `packetsReceived` у `inbound-rtp` должны расти у обоих участников. Для ручной проверки TLS и доступа из разных сетей используйте публичное развёртывание ниже.

### Публичный coturn

1. Разместите coturn на отдельном публичном IPv4-хосте с DNS-именем, например `turn.example.org`. Используйте отдельную копию `infra/coturn/turnserver.conf` и добавьте в неё `realm=turn.example.org`, `listening-ip` и `relay-ip` с адресом интерфейса хоста, `cert` и `pkey` с путями к сертификату и приватному ключу внутри контейнера. При NAT добавьте `external-ip=PUBLIC_IP/PRIVATE_IP` и сохраните номера портов при пробросе. Используйте Linux host networking или прямой проброс соответствующих портов.
2. Сгенерируйте отдельный случайный секрет командой `openssl rand -hex 32`. Передайте его backend через `TURN_SHARED_SECRET`, а coturn через `static-auth-secret` в конфигурации с ограниченным доступом. Подключите конфигурацию и сертификаты в контейнер в режиме чтения. Храните секрет вне репозитория.
3. Откройте входящие `3478/udp`, `3478/tcp`, `5349/tcp` и `49160–49223/udp` на TURN-хосте и в сетевом firewall. STUN и TURN требуют прямого доступа к этим портам. На TURN-хосте ограничьте исходящий трафик к внутренним сетям, служебным адресам хостинга и сетям управления. Дополните списки запретов в конфигурации адресами вашей инфраструктуры. Локальное исключение Compose для сети контейнера применяйте только к локальному тесту.
4. Раздавайте приложение по HTTPS и проксируйте WebSocket upgrade через WSS с исходным `Host`. Настройте backend следующими значениями, заменив домен на свой.

```sh
RTC_STUN_URLS=stun:turn.example.org:3478
RTC_TURN_URLS=turn:turn.example.org:3478?transport=udp,turn:turn.example.org:3478?transport=tcp,turns:turn.example.org:5349?transport=tcp
RTC_ICE_TRANSPORT_POLICY=all
```

Синхронизируйте часы backend и coturn. Проверьте forced relay на тестовом развёртывании, затем проверьте обычный режим с двумя устройствами в разных сетях. Для параметров TLS, квот и сетевых ограничений используйте документацию coturn. [Пример конфигурации coturn](https://github.com/coturn/coturn/blob/master/examples/etc/turnserver.conf)
