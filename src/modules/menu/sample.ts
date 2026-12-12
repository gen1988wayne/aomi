/** Sample cafe menu for "Load sample menu" (from the prototype). */
import { localSamplePrice, TEMPLATE_ROWS, validateBulkRows } from "./bulk";
import type { CurrencyCode } from "@/modules/money";
import type { OptionGroup } from "./menu";

const ROWS: string[][] = [
  TEMPLATE_ROWS[0],
  ["Coffee", "Latte", "Latte", "拿铁", "9.90", "", "Size*:Regular=0|Large=2;Milk:Oat milk=2|Almond milk=2;Temperature*:Hot=0|Iced=1", "", "ลาเต้", "Latte", "Latte"],
  ["Coffee", "Americano", "Americano", "美式咖啡", "7.90", "", "Temperature*:Hot=0|Iced=1;Sugar:Less=0|Normal=0|Extra=0", "", "อเมริกาโน่", "Americano", "Americano"],
  ["Coffee", "Kopi O", "Kopi O", "咖啡乌", "3.50", "", "Temperature*:Hot=0|Iced=0.50", "", "กาแฟดำ", "Kopi O", "Cà phê đen"],
  ["Toast", "Kaya butter toast", "Roti bakar kaya mentega", "咖椰牛油面包", "6.50", "", "Bread*:White=0|Wholemeal=0.50", "", "ขนมปังปิ้งสังขยาเนย", "Roti panggang srikaya mentega", "Bánh mì nướng kaya bơ"],
  ["Toast", "Half-boiled eggs", "Telur separuh masak", "半生熟蛋", "4.50", "", "", "", "ไข่ลวก", "Telur setengah matang", "Trứng lòng đào"],
  ["Rice & noodles", "Nasi lemak ayam", "Nasi lemak ayam", "椰浆饭配鸡", "12.90", "", "Spicy*:Mild=0|Spicy=0;Add-on(2):Fried egg=1.50|Extra sambal=1", "", "นาซิเลอมักไก่", "Nasi lemak ayam", "Cơm nasi lemak gà"],
  ["Rice & noodles", "Curry laksa", "Laksa kari", "咖喱叻沙", "13.90", "", "Noodle*:Yellow mee=0|Bihun=0|Mix=0", "", "ลักซากะหรี่", "Laksa kari", "Bún laksa cà ri"],
];

export function sampleMenu(currency: CurrencyCode = "MYR") {
  const conv = (sen: number) => localSamplePrice(sen, currency);
  const local = (groups: OptionGroup[]) => groups.map((g) => ({ ...g, choices: g.choices.map((c) => ({ ...c, price: conv(c.price) })) }));
  return validateBulkRows(ROWS).rows.map((r) => ({ ...r.item, price: conv(r.item.price), optionGroups: local(r.item.optionGroups) }));
}
