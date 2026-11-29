import mongoose from "mongoose";

const { Schema } = mongoose;

// Column / group inside a mega menu (e.g. "Categories", "Featured", "Gifting")
const menuGroupSchema = new Schema(
   {
      label: {
         type: String,
         required: [true, "Group label is required"],
         trim: true,
      },
      // Existing categories ke IDs
      children: [
         {
            type: Schema.Types.ObjectId,
            ref: "Category",
         },
      ],
   },
   { _id: true },
);

// Top-level menu item (e.g. "Shop", "New Arrivals", "Archive Sale")
const menuSchema = new Schema(
   {
      label: {
         type: String,
         required: [true, "Menu label is required"],
         trim: true,
      },
      // Product filter type: click pe URL mein jayega aur
      // collection page getProducts API mein isi type ke products fetch karega
      // e.g. "shop", "new-arrivals", "archive-sale"
      type: {
         type: String,
         required: [true, "Type is required"],
         trim: true,
         lowercase: true,
      },
      // Navbar mein kaisa dikhega
      // "link" -> simple link (children nahi honge)
      // "mega" -> dropdown/mega menu with groups
      displayType: {
         type: String,
         enum: ["link", "mega"],
         default: "link",
         required: true,
      },
      slug: {
         type: String,
         required: [true, "Slug is required"],
         trim: true,
         lowercase: true,
         unique: true,
      },
      children: {
         type: [menuGroupSchema],
         default: [],
      },
      // Navbar mein ordering ke liye
      order: {
         type: Number,
         default: 0,
      },
      isActive: {
         type: Boolean,
         default: true,
      },
   },
   { timestamps: true },
);

// "link" displayType pe children allowed nahi
menuSchema.pre("validate", function (next) {
   if (this.displayType === "link" && this.children && this.children.length > 0) {
      this.children = [];
   }
   next();
});

menuSchema.index({ order: 1 });

export default mongoose.model("Menu", menuSchema);
