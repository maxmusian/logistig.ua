# Модель даних логістичної системи

## ER-діаграма

```mermaid
erDiagram
    CLIENT ||--o{ ORDER : places
    LOCATION ||--o{ ORDER : origin
    LOCATION ||--o{ ORDER : destination
    VEHICLE ||--o{ TRIP : assigned
    DRIVER ||--o{ TRIP : drives
    DRIVER o|--o| USER_ACCOUNT : linked_to
    TRIP }o--|{ ORDER : transports
    LOCATION }o--o{ TRIP : stop
    ORDER ||--o{ TRACKING_EVENT : has
    TRIP o|--o{ TRACKING_EVENT : records
    LOCATION o|--o{ TRACKING_EVENT : occurs_at
    ORDER }o--|| TARIFF : priced_by
    SYSTEM_SETTINGS {
        string id PK
        number averageSpeedKmh
        number fuelPricePerLiter
    }
    USER_ACCOUNT {
        string id PK
        string username UK
        string role
        boolean enabled
        string driverId FK
        string passwordHash
        string passwordSalt
        number passwordIterations
    }

    CLIENT {
        string id PK
        string name
        string contactPerson
        string phone UK
        string email UK
        string address
    }
    VEHICLE {
        string id PK
        string plate UK
        string type
        number capacityTons
        number volumeM3
        string condition
        date nextMaintenance
    }
    DRIVER {
        string id PK
        string name
        string licenseNumber UK
        string licenseCategory
        string status
        string phone UK
    }
    LOCATION {
        string id PK
        string name
        string city
        string type
        string address
        number latitude
        number longitude
    }
    TARIFF {
        string id PK
        string cargoType UK
        number pricePerKm
        number pricePerTon
        number surchargeMultiplier
        number minimumCost
    }
    ORDER {
        string id PK
        string number UK
        string clientId FK
        string cargo
        string cargoType
        string originId FK
        string destinationId FK
        date loadingDate
        number weightTons
        number volumeM3
        number packageCount
        string specialConditions
        number distanceKm
        number cost
        string status
        datetime createdAt
        datetime updatedAt
    }
    TRIP {
        string id PK
        string number UK
        string vehicleId FK
        string driverId FK
        string[] orderIds
        string[] stops
        string[] completedStops
        datetime startAt
        datetime endAt
        number routeDistanceKm
        number estimatedDurationHours
        number averageSpeedKmh
        number totalWeightTons
        number totalVolumeM3
        number loadPercent
        number fuelConsumptionL
        number fuelPricePerLiter
        number fuelCost
        number simulatedProgressPercent
        string status
    }
    TRACKING_EVENT {
        string id PK
        string orderId FK
        string tripId FK
        string locationId FK
        string status
        string message
        datetime occurredAt
    }
    AUDIT_EVENT {
        string id PK
        string entity
        string entityId
        string action
        datetime at
        object before
        object after
    }
```

## Опис сутностей

| Сутність | Призначення та ключові правила |
| --- | --- |
| Клієнт (`clients`) | Контактні дані замовника; телефон та електронна адреса унікальні. |
| Транспорт (`vehicles`) | Державний номер, тип кузова, місткість, стан та дата наступного ТО; номер унікальний. |
| Водій (`drivers`) | ПІБ, номер і категорія посвідчення, статус; номер посвідчення унікальний. |
| Пункт (`locations`) | Місто, тип (склад/термінал), адреса й координати у межах широти та довготи. Відстань визначається формулою Гаверсина. |
| Тариф (`tariffs`) | Ставки за кілометр і тонну, множник надбавки та мінімальна вартість для `standard` (звичайний), `fragile` (крихкий), `hazardous` (небезпечний) або `refrigerated` (рефрижераторний) вантажу. |
| Заявка (`orders`) | Клієнт, пункти маршруту, дата завантаження, вантаж, вага, об'єм, кількість місць, особливі умови, відстань, розрахована вартість і статус. Номер генерується у форматі `ЗЯВ-РРРРММДД-0001`; переходи статусів контролюються сервісом. |
| Рейс (`trips`) | Автомобіль, водій, перелік заявок і зупинок, час та витрата пального. Номер використовує той самий формат; послідовність спільна із заявками й глобально унікальна. |
| Налаштування (`settings`) | Один запис з допустимою середньою швидкістю та ціною пального; його значення копіюються у розрахунок кожного нового рейсу. |
| Подія відстеження (`trackingEvents`) | Історична зміна статусу або повідомлення про прогрес заявки з часом і необов'язковими посиланнями на рейс та пункт. |
| Подія аудиту (`audit`) | Незмінюваний журнал створення, оновлення й видалення записів із копіями стану до/після зміни. |
| Обліковий запис (`users`) | Унікальний логін, роль і стан доступу; акаунт водія необов'язково, але не більше одного разу, пов'язаний із записом довідника. Зберігається лише PBKDF2-хеш пароля з унікальною сіллю та лічильником ітерацій. |

Дані зберігаються як версіонований JSON-об'єкт у `localStorage`. Це клієнтське навчальне сховище, а не серверна база даних; посилання між сутностями перевіряються сервісами до збереження.
