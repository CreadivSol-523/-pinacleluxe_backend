import mongoose from "mongoose";

const layoutSectionSchema = new mongoose.Schema(
   {
      kind: { type: String, enum: ["grid", "spotlight"], required: true },
      count: { type: Number, default: 8, min: 0, max: 40 },
      image: { type: String, default: "" }, // optional, is section ki apni image
      imagePosition: { type: String, enum: ["left", "right", "center"], default: "center" },
   },
   { _id: false },
);

const collectionLayoutSchema = new mongoose.Schema(
   {
      kind: { type: String, enum: ["type", "category"], required: true },
      key: { type: String, required: true, trim: true, lowercase: true }, // "shop", "new-arrival" ya category slug
      label: { type: String, trim: true, default: "" }, // admin list ke liye naam
      image: { type: String, default: "" }, // spotlight image URL
      sections: { type: [layoutSectionSchema], default: [] },
      isActive: { type: Boolean, default: true },
   },
   { timestamps: true },
);

collectionLayoutSchema.index({ kind: 1, key: 1 }, { unique: true });

export default mongoose.model("CollectionLayout", collectionLayoutSchema);
