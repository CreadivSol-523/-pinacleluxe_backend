import mongoose from "mongoose";

const CheckoutSessionSchema = new mongoose.Schema(
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: false },
        customerDetails: {
            fullName: { type: String, required: true },
            email: { type: String, required: true },
            phone: { type: String, required: true },
            address: { type: String, required: true },
            city: { type: String, required: true },
            postalCode: { type: String, required: true },
            country: { type: String, required: true },
        },
        orderItems: [
            {
                product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
                name: { type: String, required: true },
                price: { type: Number, required: true },
                quantity: { type: Number, required: true, min: 1 },
                image: { type: String },
                material: { type: String },
                colorVariants: { type: String },
                region: { type: mongoose.Schema.Types.ObjectId, ref: "Region" },
            },
        ],
        itemsPrice: { type: Number, required: true },
        taxPrice: { type: Number, default: 0 },
        shippingPrice: { type: Number, required: true, default: 0 },
        totalPrice: { type: Number, required: true },
        currency: { type: String },
        region: { type: mongoose.Schema.Types.ObjectId, ref: "Region" },
        paymentMethod: { type: String, required: true, default: "Online" },
        paymentGateway: {
            type: String,
            enum: ["PayFast", "Stripe", "COD"],
            required: true,
        },
        detectedCountry: { type: String },
        gatewayTransactionId: { type: String }, // e.g. PaymentIntent ID or Basket ID
        status: {
            type: String,
            enum: ["pending", "completed", "failed", "expired"],
            default: "pending",
        },
        orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order" }, // set when order is finally created
        expiresAt: {
            type: Date,
            default: () => new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours TTL
            index: { expires: "24h" },
        },
    },
    { timestamps: true }
);

const CheckoutSessionModel = mongoose.model("CheckoutSession", CheckoutSessionSchema);

export default CheckoutSessionModel;
