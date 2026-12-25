import { categoryPage } from "./_category.js";
import { text } from "./_shared.js";

export const onRequestGet = (context) => categoryPage(context, text(new URL(context.request.url).searchParams.get("slug"), 80));
