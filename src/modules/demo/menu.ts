/**
 * The demo cafe's menu (rebuilt every day). Photos are illustrations shipped
 * with the app in /public/demo; owners replace them with real photos.
 */
export type DemoChoice = { name: string; name_ms: string; name_zh: string; price: number };
export type DemoGroup = { name: string; name_ms: string; name_zh: string; required: boolean; maxPicks: number; choices: DemoChoice[] };
export type DemoItem = { slug: string; emoji: string; name: string; name_ms: string; name_zh: string; description: string; price: number; options?: DemoGroup[] };
export type DemoCategory = { name: string; name_ms: string; name_zh: string; station: "bar" | "kitchen"; color: [string, string]; items: DemoItem[] };

const c = (name: string, name_ms: string, name_zh: string, price = 0): DemoChoice => ({ name, name_ms, name_zh, price });
const SIZE: DemoGroup = { name: "Size", name_ms: "Saiz", name_zh: "大小", required: true, maxPicks: 1, choices: [c("Regular", "Biasa", "普通"), c("Large", "Besar", "大杯", 200)] };
const TEMP: DemoGroup = { name: "Temperature", name_ms: "Suhu", name_zh: "冷热", required: true, maxPicks: 1, choices: [c("Hot", "Panas", "热"), c("Iced", "Ais", "冰", 100)] };
const MILK: DemoGroup = { name: "Milk", name_ms: "Susu", name_zh: "奶类", required: false, maxPicks: 1, choices: [c("Oat milk", "Susu oat", "燕麦奶", 200), c("Almond milk", "Susu badam", "杏仁奶", 200)] };
const SUGAR: DemoGroup = { name: "Sugar", name_ms: "Gula", name_zh: "甜度", required: false, maxPicks: 1, choices: [c("Less sweet", "Kurang manis", "少甜"), c("No sugar", "Tanpa gula", "无糖")] };
const SPICY: DemoGroup = { name: "Spicy level", name_ms: "Tahap pedas", name_zh: "辣度", required: true, maxPicks: 1, choices: [c("Mild", "Sederhana", "小辣"), c("Spicy", "Pedas", "辣"), c("Extra spicy", "Sangat pedas", "特辣")] };
const ADDON: DemoGroup = { name: "Add-on", name_ms: "Tambahan", name_zh: "加料", required: false, maxPicks: 2, choices: [c("Fried egg", "Telur goreng", "煎蛋", 150), c("Extra sambal", "Sambal tambahan", "加参巴", 100)] };

export const DEMO_MENU: DemoCategory[] = [
  {
    name: "Coffee", name_ms: "Kopi", name_zh: "咖啡", station: "bar", color: ["#f6e3cf", "#d9a777"],
    items: [
      { slug: "latte", emoji: "☕", name: "Latte", name_ms: "Latte", name_zh: "拿铁", description: "Double shot, silky milk.", price: 990, options: [SIZE, TEMP, MILK] },
      { slug: "cappuccino", emoji: "☕", name: "Cappuccino", name_ms: "Cappuccino", name_zh: "卡布奇诺", description: "Rich foam, cocoa dust.", price: 990, options: [SIZE, TEMP] },
      { slug: "spanish-latte", emoji: "🥛", name: "Spanish latte", name_ms: "Latte Sepanyol", name_zh: "西班牙拿铁", description: "With condensed milk.", price: 1190, options: [SIZE, TEMP] },
      { slug: "americano", emoji: "☕", name: "Americano", name_ms: "Americano", name_zh: "美式咖啡", description: "", price: 790, options: [TEMP, SUGAR] },
      { slug: "kopi-o", emoji: "🫖", name: "Kopi O", name_ms: "Kopi O", name_zh: "咖啡乌", description: "Traditional black coffee.", price: 350, options: [TEMP, SUGAR] },
    ],
  },
  {
    name: "Non-coffee", name_ms: "Bukan kopi", name_zh: "非咖啡", station: "bar", color: ["#e2f1dc", "#93c47d"],
    items: [
      { slug: "matcha", emoji: "🍵", name: "Matcha latte", name_ms: "Latte matcha", name_zh: "抹茶拿铁", description: "Japanese matcha.", price: 1290, options: [SIZE, TEMP, MILK] },
      { slug: "teh-tarik", emoji: "🧋", name: "Teh tarik", name_ms: "Teh tarik", name_zh: "拉茶", description: "Pulled milk tea.", price: 450, options: [TEMP, SUGAR] },
      { slug: "lemon-tea", emoji: "🍋", name: "Iced lemon tea", name_ms: "Teh ais limau", name_zh: "冰柠檬茶", description: "", price: 590 },
      { slug: "chocolate", emoji: "🍫", name: "Chocolate", name_ms: "Coklat", name_zh: "巧克力", description: "", price: 1090, options: [TEMP] },
    ],
  },
  {
    name: "Breakfast", name_ms: "Sarapan", name_zh: "早餐", station: "kitchen", color: ["#fff2c9", "#f2c14e"],
    items: [
      { slug: "kaya-toast", emoji: "🍞", name: "Kaya butter toast", name_ms: "Roti bakar kaya mentega", name_zh: "咖椰牛油面包", description: "Charcoal toast, kaya, butter.", price: 650 },
      { slug: "eggs", emoji: "🥚", name: "Half-boiled eggs", name_ms: "Telur separuh masak", name_zh: "半生熟蛋", description: "Two eggs, soy sauce, pepper.", price: 450 },
      { slug: "croissant", emoji: "🥐", name: "Butter croissant", name_ms: "Croissant mentega", name_zh: "牛油可颂", description: "Baked every morning.", price: 890 },
    ],
  },
  {
    name: "Rice & noodles", name_ms: "Nasi & mi", name_zh: "饭与面", station: "kitchen", color: ["#fde0d6", "#e8896a"],
    items: [
      { slug: "nasi-lemak", emoji: "🍛", name: "Nasi lemak ayam", name_ms: "Nasi lemak ayam", name_zh: "椰浆饭配鸡", description: "Fried chicken, sambal, egg.", price: 1290, options: [SPICY, ADDON] },
      { slug: "laksa", emoji: "🍜", name: "Curry laksa", name_ms: "Laksa kari", name_zh: "咖喱叻沙", description: "Spicy coconut curry broth.", price: 1390, options: [SPICY] },
      { slug: "mee-goreng", emoji: "🍝", name: "Mee goreng mamak", name_ms: "Mi goreng mamak", name_zh: "嘛嘛炒面", description: "", price: 1190, options: [SPICY, ADDON] },
      { slug: "chicken-chop", emoji: "🍗", name: "Chicken chop", name_ms: "Chicken chop", name_zh: "鸡扒", description: "Black pepper sauce, fries.", price: 1890 },
    ],
  },
  {
    name: "Cakes", name_ms: "Kek", name_zh: "蛋糕", station: "bar", color: ["#f3e1f4", "#c58bc9"],
    items: [
      { slug: "cheesecake", emoji: "🍰", name: "Burnt cheesecake", name_ms: "Kek keju bakar", name_zh: "巴斯克芝士蛋糕", description: "", price: 1290 },
      { slug: "brownie", emoji: "🍨", name: "Brownie with ice cream", name_ms: "Brownie dengan aiskrim", name_zh: "布朗尼配冰淇淋", description: "", price: 1190 },
    ],
  },
];

export const demoPhotoPath = (slug: string) => `/demo/${slug}.jpg`;

/** Payload for public.reset_demo(). */
export function demoMenuPayload() {
  return {
    categories: DEMO_MENU.map((cat, i) => ({ name: cat.name, name_ms: cat.name_ms, name_zh: cat.name_zh, station: cat.station, sort: i })),
    items: DEMO_MENU.flatMap((cat) =>
      cat.items.map((it, i) => ({
        category: cat.name,
        name: it.name,
        name_ms: it.name_ms,
        name_zh: it.name_zh,
        description: it.description,
        price: it.price,
        photo: demoPhotoPath(it.slug),
        options: it.options ?? [],
        sort: i,
      })),
    ),
  };
}

/** The demo cafe's sample payment QR (marked "demo, do not pay"). */
export const DEMO_PAY_QR = "/demo/pay-qr.png";
/** Picture of the demo cafe's sample pop-up. */
export const DEMO_POPUP_IMAGE = "/demo/matcha.jpg";
