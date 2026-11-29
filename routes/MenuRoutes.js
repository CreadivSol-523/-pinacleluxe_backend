import express from "express";
import { createMenu, deleteMenu, getAllMenus, getMenuById, getMenuTypes, getPublicMenus, reorderMenus, updateMenu } from "../controllers/MenuController.js";
const router = express.Router();

// Apna auth middleware yahan import karo, e.g.:
// import { protect, adminOnly } from "../middleware/auth.js";

// Public (storefront navbar)
router.get("/", getPublicMenus);
router.get("/types", getMenuTypes);
// Admin (CMS panel) - inpe protect, adminOnly laga dena
router.get("/admin", /* protect, adminOnly, */ getAllMenus);
router.patch("/reorder", /* protect, adminOnly, */ reorderMenus);
router.post("/", /* protect, adminOnly, */ createMenu);
router.get("/:id", /* protect, adminOnly, */ getMenuById);
router.put("/:id", /* protect, adminOnly, */ updateMenu);
router.delete("/:id", /* protect, adminOnly, */ deleteMenu);

export default router;
