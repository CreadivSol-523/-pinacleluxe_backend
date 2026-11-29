import MenuSchema from "../models/MenuSchema.js";

// Public ke liye category se kaun si fields chahiye
const CATEGORY_SELECT = "name slug image";

// Populate ke baad deleted categories (null) hata do
const cleanMenu = (menu) => {
   const obj = menu.toObject ? menu.toObject() : menu;
   obj.children = (obj.children || []).map((group) => ({
      ...group,
      children: (group.children || []).filter(Boolean),
   }));
   return obj;
};

// GET /api/menus  (public, navbar ke liye)
export const getPublicMenus = async (req, res) => {
   try {
      const menus = await MenuSchema.find({ isActive: true }).sort({ order: 1, createdAt: 1 }).populate({ path: "children.children", select: CATEGORY_SELECT });

      res.status(200).json({
         success: true,
         data: menus.map(cleanMenu),
      });
   } catch (error) {
      res.status(500).json({ success: false, message: error.message });
   }
};

// GET /api/menus/admin  (admin, active + inactive sab)
export const getAllMenus = async (req, res) => {
   try {
      const menus = await MenuSchema.find().sort({ order: 1, createdAt: 1 }).populate({ path: "children.children", select: CATEGORY_SELECT });

      res.status(200).json({
         success: true,
         data: menus.map(cleanMenu),
      });
   } catch (error) {
      res.status(500).json({ success: false, message: error.message });
   }
};

export const getMenuTypes = async (req, res) => {
   try {
      const filter = req.query.active === "true" ? { isActive: true } : {};

      const menus = await MenuSchema.find(filter).sort({ order: 1, createdAt: 1 }).select("label type").lean();

      const seen = new Set();
      const types = [];

      for (const menu of menus) {
         if (seen.has(menu.type)) continue;
         seen.add(menu.type);
         types.push({ label: menu.label, type: menu.type });
      }

      res.status(200).json({ success: true, data: types });
   } catch (error) {
      res.status(500).json({ success: false, message: error.message });
   }
};

// GET /api/menus/:id  (admin, edit form ke liye)
export const getMenuById = async (req, res) => {
   try {
      const menu = await MenuSchema.findById(req.params.id).populate({
         path: "children.children",
         select: CATEGORY_SELECT,
      });

      if (!menu) {
         return res.status(404).json({ success: false, message: "Menu not found" });
      }

      res.status(200).json({ success: true, data: cleanMenu(menu) });
   } catch (error) {
      res.status(500).json({ success: false, message: error.message });
   }
};

// POST /api/menus
export const createMenu = async (req, res) => {
   try {
      const { label, type, displayType, slug, children, order, isActive } = req.body;

      const menu = await MenuSchema.create({
         label,
         type,
         displayType,
         slug,
         children,
         order,
         isActive,
      });

      res.status(201).json({ success: true, data: menu });
   } catch (error) {
      if (error.code === 11000) {
         return res.status(400).json({ success: false, message: "Slug already exists" });
      }
      if (error.name === "ValidationError") {
         return res.status(400).json({ success: false, message: error.message });
      }
      res.status(500).json({ success: false, message: error.message });
   }
};

// PUT /api/menus/:id
export const updateMenu = async (req, res) => {
   try {
      const { label, type, displayType, slug, children, order, isActive } = req.body;

      const menu = await MenuSchema.findById(req.params.id);
      if (!menu) {
         return res.status(404).json({ success: false, message: "Menu not found" });
      }

      if (label !== undefined) menu.label = label;
      if (type !== undefined) menu.type = type;
      if (displayType !== undefined) menu.displayType = displayType;
      if (slug !== undefined) menu.slug = slug;
      if (children !== undefined) menu.children = children;
      if (order !== undefined) menu.order = order;
      if (isActive !== undefined) menu.isActive = isActive;

      // save() use kiya taake pre-validate hook (link type => children empty) chale
      await menu.save();

      res.status(200).json({ success: true, data: menu });
   } catch (error) {
      if (error.code === 11000) {
         return res.status(400).json({ success: false, message: "Slug already exists" });
      }
      if (error.name === "ValidationError") {
         return res.status(400).json({ success: false, message: error.message });
      }
      res.status(500).json({ success: false, message: error.message });
   }
};

// DELETE /api/menus/:id
export const deleteMenu = async (req, res) => {
   try {
      const menu = await MenuSchema.findByIdAndDelete(req.params.id);

      if (!menu) {
         return res.status(404).json({ success: false, message: "Menu not found" });
      }

      res.status(200).json({ success: true, message: "Menu deleted" });
   } catch (error) {
      res.status(500).json({ success: false, message: error.message });
   }
};

// PATCH /api/menus/reorder
// body: { items: [{ id: "...", order: 0 }, { id: "...", order: 1 }] }
export const reorderMenus = async (req, res) => {
   try {
      const { items } = req.body;

      if (!Array.isArray(items) || items.length === 0) {
         return res.status(400).json({ success: false, message: "items array is required" });
      }

      await MenuSchema.bulkWrite(
         items.map((item) => ({
            updateOne: {
               filter: { _id: item.id },
               update: { $set: { order: item.order } },
            },
         })),
      );

      res.status(200).json({ success: true, message: "Menu order updated" });
   } catch (error) {
      res.status(500).json({ success: false, message: error.message });
   }
};
