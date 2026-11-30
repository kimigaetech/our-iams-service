// Structure templates offered on the first start. Not sample data: these are classes
// (what kinds of equipment exist) with their fields; no models, sites or units.
//
// The structure is one spine for everybody:  class tree  →  model  →  unit.
//   class  — a kind of equipment; classes nest, and a nested class inherits every field of its parents;
//   model  — a make and model inside a class: values of "model" fields, size, photo, service interval;
//   unit   — one physical item with an inventory number: values of "unit" fields, state, place, holder.
// The tree and the fields change freely, but never the spine, so reports, operations and imports always
// work the same way.

const f = (key, ka, en, ru, type = "text", level = "model", extra = {}) => ({ key, label: { ka, en, ru }, type, level, ...extra });
const c = (key, icon, ka, en, ru, ex, fields = [], children = []) => ({ key, icon, name: { ka, en, ru }, example: ex, fields, children });
const ex = (ka, en, ru) => ({ ka, en, ru });

const RETAIL = [
  c("fixtures", "shelf", "სავაჭრო აღჭურვილობა", "Retail fixtures", "Торговое оборудование", ex("კედლის სტელაჟი 1.25 მ", "Wall shelving unit 1.25 m", "Пристенный стеллаж 1,25 м"),
    [f("finish", "ფერი, საფარი", "Colour, finish", "Цвет, покрытие")],
    [
      c("shelving", "shelf", "სტელაჟები", "Shelving", "Стеллажи", ex("ცალმხრივი სტელაჟი 2.2 მ × 1 მ", "Single-sided gondola 2.2 m × 1 m", "Островной стеллаж 2,2 × 1 м"),
        [f("shelves", "თაროების რაოდენობა", "Number of shelves", "Количество полок", "number"), f("load", "დატვირთვა თაროზე, კგ", "Load per shelf, kg", "Нагрузка на полку, кг", "number")]),
      c("showcases", "box", "ვიტრინები", "Showcases", "Витрины", ex("შუშის ვიტრინა განათებით 1 მ", "Glass showcase with lighting 1 m", "Стеклянная витрина с подсветкой 1 м"),
        [f("lighting", "განათება", "Lighting", "Подсветка", "bool")]),
      c("checkouts", "cart", "სალაროს ბოქსები", "Checkout counters", "Кассовые боксы", ex("სალაროს ბოქსი ლენტით 1.6 მ", "Checkout counter with belt 1.6 m", "Кассовый бокс с лентой 1,6 м"),
        [f("belt", "ლენტით", "With belt", "С лентой", "bool")]),
      c("trolleys", "cart", "ურიკები და კალათები", "Trolleys and baskets", "Тележки и корзины", ex("სავაჭრო ურიკა 100 ლ", "Shopping trolley 100 l", "Покупательская тележка 100 л")),
    ]),
  c("refrigeration", "snow", "სამაცივრო აღჭურვილობა", "Refrigeration", "Холодильное оборудование", ex("სამაცივრო ვიტრინა 2.5 მ", "Refrigerated display case 2.5 m", "Холодильная горка 2,5 м"),
    [
      f("tempMin", "ტემპერატურა, მინ. °C", "Temperature min, °C", "Температура мин., °C", "number"),
      f("tempMax", "ტემპერატურა, მაქს. °C", "Temperature max, °C", "Температура макс., °C", "number"),
      f("refrigerant", "მაცივარაგენტი", "Refrigerant", "Хладагент", "select", "model", { options: ["R290", "R404A", "R134a", "R744 (CO₂)", "R448A"] }),
      f("power", "სიმძლავრე, კვტ", "Power, kW", "Мощность, кВт", "number"),
    ],
    [
      c("multidecks", "snow", "სამაცივრო ვიტრინები", "Multideck displays", "Холодильные горки", ex("ღია სამაცივრო ვიტრინა 2.5 მ", "Open multideck 2.5 m", "Открытая холодильная горка 2,5 м")),
      c("freezers", "snow", "საყინულეები", "Freezers", "Морозильные лари", ex("საყინულე ლარი 2 მ", "Chest freezer 2 m", "Морозильный ларь 2 м")),
      c("cabinets", "snow", "სამაცივრო კარადები", "Refrigerated cabinets", "Холодильные шкафы", ex("შუშის კარიანი მაცივარი 700 ლ", "Glass-door cooler 700 l", "Шкаф со стеклянной дверью 700 л")),
      c("coldrooms", "snow", "სამაცივრო კამერები", "Cold rooms", "Холодильные камеры", ex("სამაცივრო კამერა 12 მ³", "Cold room 12 m³", "Холодильная камера 12 м³")),
    ]),
  c("pos", "receipt", "სალარო და სასწორები", "POS and scales", "Кассовое и весовое", ex("POS-ტერმინალი 15″", "POS terminal 15″", "POS-терминал 15″"),
    [f("ip", "IP მისამართი", "IP address", "IP-адрес", "text", "unit")],
    [
      c("terminals", "receipt", "POS-ტერმინალები", "POS terminals", "POS-терминалы", ex("POS-ტერმინალი სენსორული 15″", "Touch POS terminal 15″", "Сенсорный POS-терминал 15″")),
      c("fiscal", "receipt", "ფისკალური აპარატები", "Fiscal devices", "Фискальные регистраторы", ex("ფისკალური პრინტერი", "Fiscal printer", "Фискальный принтер"),
        [f("regNo", "რეგისტრაციის ნომერი (RS.ge)", "Registration number (RS.ge)", "Регистрационный номер (RS.ge)", "text", "unit")]),
      c("scanners", "scan", "შტრიხკოდის სკანერები", "Barcode scanners", "Сканеры штрихкодов", ex("ხელის 2D სკანერი", "Handheld 2D scanner", "Ручной 2D-сканер")),
      c("scales", "scale", "სასწორები", "Scales", "Весы", ex("სასწორი ეტიკეტის ბეჭდვით 15 კგ", "Label printing scale 15 kg", "Весы с печатью этикеток 15 кг"),
        [f("maxKg", "მაქს. წონა, კგ", "Max weight, kg", "Макс. вес, кг", "number"), f("verifiedAt", "შემოწმების თარიღი", "Verification date", "Дата поверки", "date", "unit")]),
      c("payment", "card", "საგადახდო ტერმინალები", "Payment terminals", "Платёжные терминалы", ex("საბანკო ტერმინალი", "Card payment terminal", "Банковский терминал"),
        [f("bank", "ბანკი", "Bank", "Банк", "text", "unit"), f("tid", "ტერმინალის ID", "Terminal ID", "ID терминала", "text", "unit")]),
    ]),
  c("it", "monitor", "IT აღჭურვილობა", "IT equipment", "ИТ-оборудование", ex("ნოუთბუქი 14″", "Laptop 14″", "Ноутбук 14″"),
    [f("mac", "MAC მისამართი", "MAC address", "MAC-адрес", "text", "unit"), f("hostname", "ჰოსტის სახელი", "Hostname", "Имя хоста", "text", "unit")],
    [
      c("computers", "monitor", "კომპიუტერები", "Computers", "Компьютеры", ex("სისტემური ბლოკი i5 / 16 GB", "Desktop i5 / 16 GB", "Системный блок i5 / 16 ГБ"),
        [f("cpu", "პროცესორი", "CPU", "Процессор"), f("ram", "ოპერატიული მეხსიერება, GB", "RAM, GB", "Оперативная память, ГБ", "number")]),
      c("laptops", "monitor", "ნოუთბუქები", "Laptops", "Ноутбуки", ex("ნოუთბუქი 14″ i5 / 16 GB", "Laptop 14″ i5 / 16 GB", "Ноутбук 14″ i5 / 16 ГБ"),
        [f("cpu", "პროცესორი", "CPU", "Процессор"), f("ram", "ოპერატიული მეხსიერება, GB", "RAM, GB", "Оперативная память, ГБ", "number")]),
      c("displays", "monitor", "მონიტორები და ეკრანები", "Monitors and screens", "Мониторы и экраны", ex("მონიტორი 24″", "Monitor 24″", "Монитор 24″"),
        [f("diagonal", "დიაგონალი, ″", "Diagonal, ″", "Диагональ, ″", "number")]),
      c("printers", "printer", "პრინტერები და MFU", "Printers and MFPs", "Принтеры и МФУ", ex("ეტიკეტების პრინტერი", "Label printer", "Принтер этикеток")),
      c("network", "wifi", "ქსელური აღჭურვილობა", "Network equipment", "Сетевое оборудование", ex("როუტერი", "Router", "Маршрутизатор")),
      c("mobile", "phone", "ტაბლეტები და მონაცემთა შემგროვებლები", "Tablets and handheld terminals", "Планшеты и ТСД", ex("მონაცემთა შემგროვებელი Android", "Android handheld terminal", "ТСД на Android"),
        [f("imei", "IMEI", "IMEI", "IMEI", "text", "unit")]),
    ]),
  c("security", "shield", "უსაფრთხოება", "Security", "Безопасность", ex("IP-კამერა 4 მპ", "IP camera 4 MP", "IP-камера 4 Мп"),
    [],
    [
      c("cameras", "camera", "ვიდეოკამერები", "CCTV cameras", "Камеры видеонаблюдения", ex("გუმბათისებრი IP-კამერა 4 მპ", "Dome IP camera 4 MP", "Купольная IP-камера 4 Мп"),
        [f("ip", "IP მისამართი", "IP address", "IP-адрес", "text", "unit")]),
      c("recorders", "camera", "ვიდეორეგისტრატორები", "Video recorders", "Видеорегистраторы", ex("NVR 16 არხი", "NVR 16 channels", "Видеорегистратор на 16 каналов")),
      c("eas", "shield", "ანტიქურდობის ჭიშკრები", "Anti-theft gates", "Антикражные ворота", ex("AM ჭიშკარი, 2 ანტენა", "AM gate, 2 antennas", "Антикражные ворота AM, 2 антенны")),
      c("alarm", "shield", "სიგნალიზაცია", "Alarm systems", "Сигнализация", ex("სახანძრო სიგნალიზაციის პანელი", "Fire alarm panel", "Панель пожарной сигнализации")),
    ]),
  c("logistics", "truck", "საწყობი და ლოჯისტიკა", "Warehouse and logistics", "Склад и логистика", ex("ჰიდრავლიკური ურიკა 2.5 ტ", "Pallet jack 2.5 t", "Гидравлическая тележка 2,5 т"),
    [f("capacity", "ტვირთამწეობა, კგ", "Capacity, kg", "Грузоподъёмность, кг", "number")],
    [
      c("forklifts", "truck", "ჩამტვირთავები და შტაბელერები", "Forklifts and stackers", "Погрузчики и штабелёры", ex("ელექტრო შტაბელერი 1.2 ტ", "Electric stacker 1.2 t", "Электроштабелёр 1,2 т"),
        [f("hours", "მოტოსაათები", "Engine hours", "Моточасы", "number", "unit")]),
      c("jacks", "truck", "ჰიდრავლიკური ურიკები", "Pallet jacks", "Гидравлические тележки", ex("ჰიდრავლიკური ურიკა 2.5 ტ", "Pallet jack 2.5 t", "Гидравлическая тележка 2,5 т")),
      c("racking", "shelf", "პალეტური სტელაჟები", "Pallet racking", "Паллетные стеллажи", ex("პალეტური სტელაჟი 3 იარუსი", "Pallet rack, 3 levels", "Паллетный стеллаж, 3 яруса")),
    ]),
  c("facility", "bolt", "საინჟინრო სისტემები", "Building systems", "Инженерные системы", ex("კონდიციონერი 24 000 BTU", "Air conditioner 24,000 BTU", "Кондиционер 24 000 BTU"),
    [f("power", "სიმძლავრე, კვტ", "Power, kW", "Мощность, кВт", "number")],
    [
      c("hvac", "wind", "კონდიცირება და ვენტილაცია", "Air conditioning and ventilation", "Кондиционирование и вентиляция", ex("სპლიტ-სისტემა 24 000 BTU", "Split system 24,000 BTU", "Сплит-система 24 000 BTU")),
      c("power", "bolt", "ელკვება და UPS", "Power and UPS", "Электропитание и ИБП", ex("UPS 3 კვა", "UPS 3 kVA", "ИБП 3 кВА")),
      c("generators", "bolt", "გენერატორები", "Generators", "Генераторы", ex("დიზელის გენერატორი 30 კვა", "Diesel generator 30 kVA", "Дизельный генератор 30 кВА")),
      c("lighting", "sun", "განათება", "Lighting", "Освещение", ex("LED სანათი 600×600", "LED panel 600×600", "Светодиодная панель 600×600")),
    ]),
  c("furniture", "chair", "ავეჯი და ინვენტარი", "Furniture and fittings", "Мебель и инвентарь", ex("სამუშაო მაგიდა 1.4 მ", "Office desk 1.4 m", "Рабочий стол 1,4 м")),
];

export const PRESETS = {
  retail: { name: { ka: "საცალო ვაჭრობა (რეკომენდებული)", en: "Retail (recommended)", ru: "Ритейл (рекомендуется)" }, tree: RETAIL },
  empty: { name: { ka: "ცარიელი — სტრუქტურას თავად შევქმნი", en: "Empty — I will build the structure", ru: "Пусто — структуру создам сам" }, tree: [] },
};

/** Flattens a template into class documents with parent links. */
export function presetClasses(name, newId) {
  const out = [];
  const walk = (nodes, parent, depth) => nodes.forEach((n, i) => {
    const id = newId();
    out.push({ id, parent, key: n.key, icon: n.icon, name: n.name, example: n.example ?? null, fields: n.fields ?? [], sort: i, pinned: false });
    walk(n.children ?? [], id, depth + 1);
  });
  walk(PRESETS[name]?.tree ?? [], null, 0);
  return out;
}
