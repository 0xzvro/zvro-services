import { categoryPage } from "../_category.js";

export const onRequestGet = (context) => categoryPage(context, String(context.params.slug));
