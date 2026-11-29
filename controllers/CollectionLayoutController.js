import CollectionLayout from "../models/CollectionLayout.js";
import { assertCloudinaryUrl } from "../utils/cloudinaryUrl.js";
import { destroyCloudinaryUrls } from "../utils/ProductUploadHelpers.js";

const KINDS = ["type", "category"];
const SECTION_KINDS = ["grid", "spotlight"];

const normalizeKey = (v) =>
   String(v || "")
      .trim()
      .toLowerCase();

const POSITIONS = ["left", "right", "center"];

const badRequest = (message) => {
   const err = new Error(message);
   err.status = 400;
   return err;
};

const sanitizeSections = (raw) => {
   let sections = raw;
   if (typeof sections === "string") {
      try {
         sections = JSON.parse(sections);
      } catch {
         throw badRequest("sections must be valid JSON");
      }
   }
   if (!Array.isArray(sections)) throw badRequest("sections must be an array");

   return sections.map((s) => {
      if (!SECTION_KINDS.includes(s?.kind)) throw badRequest(`Invalid section kind: ${s?.kind}`);

      const section = { kind: s.kind, count: Math.min(40, Math.max(0, Number(s.count) || 0)) };

      const image = typeof s.image === "string" ? s.image.trim() : "";
      if (image) {
         if (s.imagePosition !== undefined && !POSITIONS.includes(s.imagePosition)) {
            throw badRequest(`Invalid image position: ${s.imagePosition}`);
         }
         try {
            section.image = assertCloudinaryUrl(image);
         } catch (e) {
            throw badRequest(e.message || "Invalid image URL");
         }
         section.imagePosition = s.imagePosition || "center";
      }
      return section;
   });
};

// ADMIN: saari saved layouts (admin list ye menu + categories ke saath merge karegi)
export const getCollectionLayouts = async (req, res) => {
   try {
      const layouts = await CollectionLayout.find().sort({ createdAt: 1 }).lean();
      return res.status(200).json({ success: true, data: layouts });
   } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
   }
};

// PUBLIC: collection page ke liye. category di ho to category, warna type
export const resolveCollectionLayout = async (req, res) => {
   try {
      const { category, type } = req.query;

      let query = null;
      if (category) query = { kind: "category", key: normalizeKey(category) };
      else if (type) query = { kind: "type", key: normalizeKey(type) };

      if (!query) return res.status(200).json({ success: true, data: null });

      const layout = await CollectionLayout.findOne({ ...query, isActive: true }).lean();

      // null = frontend apna default layout dikhaye
      return res.status(200).json({ success: true, data: layout || null });
   } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
   }
};

// ADMIN: create + update ek hi call (upsert)
export const saveCollectionLayout = async (req, res) => {
   try {
      const kind = req.params.kind;
      const key = normalizeKey(req.params.key);

      if (!KINDS.includes(kind) || !key) {
         return res.status(400).json({ success: false, message: "Invalid kind or key" });
      }

      const existing = await CollectionLayout.findOne({ kind, key });
      const update = {};
      const urlsToDestroy = [];

      if (req.body.label !== undefined) update.label = String(req.body.label).trim();

      if (req.body.isActive !== undefined) {
         update.isActive = req.body.isActive === true || req.body.isActive === "true";
      }

      if (req.body.sections !== undefined) {
         update.sections = sanitizeSections(req.body.sections);

         // jo purani section images ab kisi section mein nahi, wo delete hongi
         const keep = new Set(update.sections.map((s) => s.image).filter(Boolean));
         (existing?.sections || []).forEach((s) => {
            if (s.image && !keep.has(s.image)) urlsToDestroy.push(s.image);
         });
      }

      // legacy top-level image (purane layouts ka fallback)
      if (req.body.image !== undefined) {
         if (req.body.image === "") {
            if (existing?.image) urlsToDestroy.push(existing.image);
            update.image = "";
         } else {
            const newUrl = assertCloudinaryUrl(req.body.image);
            if (existing?.image && existing.image !== newUrl) urlsToDestroy.push(existing.image);
            update.image = newUrl;
         }
      }

      const layout = await CollectionLayout.findOneAndUpdate({ kind, key }, { $set: update, $setOnInsert: { kind, key } }, { new: true, upsert: true, runValidators: true });

      // DB save hone ke baad hi purani images delete karo
      const inUse = new Set([layout.image, ...(layout.sections || []).map((s) => s.image)].filter(Boolean));
      await destroyCloudinaryUrls([...new Set(urlsToDestroy)].filter((u) => !inUse.has(u)));

      return res.status(200).json({ success: true, message: "Layout saved successfully", data: layout });
   } catch (error) {
      return res.status(error.status || 500).json({ success: false, message: error.message });
   }
};

// ADMIN: layout reset (default par wapas)
// ADMIN: layout reset (default par wapas)
export const deleteCollectionLayout = async (req, res) => {
   try {
      const { kind } = req.params;
      const key = normalizeKey(req.params.key);

      const layout = await CollectionLayout.findOneAndDelete({ kind, key });
      if (!layout) {
         return res.status(404).json({ success: false, message: "Layout not found" });
      }

      // top-level (legacy) image + har section ki image, duplicates hata kar
      const urls = [layout.image, ...(layout.sections || []).map((s) => s.image)].filter(Boolean);
      await destroyCloudinaryUrls([...new Set(urls)]);

      return res.status(200).json({ success: true, message: "Layout deleted successfully" });
   } catch (error) {
      return res.status(500).json({ success: false, message: error.message });
   }
};
