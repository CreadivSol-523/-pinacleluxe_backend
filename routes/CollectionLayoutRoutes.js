import express from "express";
import { getCollectionLayouts, resolveCollectionLayout, saveCollectionLayout, deleteCollectionLayout } from "../controllers/CollectionLayoutController.js";

const router = express.Router();

// Public
router.get("/resolve", resolveCollectionLayout);

// Admin (apna auth/admin middleware yahan lagao)
router.get("/", getCollectionLayouts);
router.put("/:kind/:key", saveCollectionLayout);
router.delete("/:kind/:key", deleteCollectionLayout);

export default router;
