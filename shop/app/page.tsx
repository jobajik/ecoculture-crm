import Shop from "./Shop";
import { fetchCatalog, type Catalog } from "@/lib/api";

// Первая витрина приходит вместе со страницей и обновляется раз в две минуты; дальше её освежает браузер.
export const revalidate = 120;

export default async function Page() {
  let initial: Catalog | null = null;
  try {
    initial = await fetchCatalog("almaty", { next: { revalidate: 120 } });
  } catch {
    initial = null;
  }
  return <Shop initial={initial} />;
}
