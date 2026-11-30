import mongoose from "mongoose";
import ProductModel from "../models/ProductSchema.js";
import OrderModel from "../models/OrderSchema.js";
import CheckoutSessionModel from "../models/CheckoutSessionSchema.js";

const idOf = (v) => (v && v._id ? v._id : v)?.toString();

/**
 * Resolves unit price on the backend based on product, variant material, and region.
 */
export const resolveUnitPrice = (product, { material, regionId }) => {
    let priceList;

    if (product.isVariable) {
        const variant = product.variants?.find((v) => v.material === material);
        if (!variant) {
            throw new Error(`Material "${material || ""}" is not available for ${product.name}`);
        }
        priceList = variant.price;
    } else {
        priceList = product.pricing;
    }

    const entry = priceList?.find((p) => idOf(p.region) === String(regionId));
    if (!entry) {
        throw new Error(`${product.name} is not available for the selected region`);
    }

    const base = Number(entry.price) || 0;
    const discount = Number(entry.discountValue) || 0;
    const unitPrice = entry.discountMode === "percentage" ? base - (base * discount) / 100 : base - discount;

    return {
        unitPrice: Math.max(0, unitPrice),
        regionId: idOf(entry.region),
        currency: entry.region?.currency || null,
    };
};

/**
 * Validates checkout items, verifies stock and calculates actual server-side prices.
 * (Does NOT deduct stock or create permanent Order yet)
 */
export const validateAndCalculateItems = async (orderItems) => {
    let itemsPrice = 0;
    let orderRegionId = null;
    let orderCurrency = null;
    const verifiedItems = [];

    for (const item of orderItems) {
        const requestedQty = Number(item.quantity);
        if (!requestedQty || requestedQty <= 0) {
            throw new Error(`Invalid quantity for product ID: ${item.product}`);
        }

        const regionId = item.region || item.regionId;
        if (!regionId) {
            throw new Error(`Region is required for item: ${item.name || item.product}`);
        }

        const product = await ProductModel.findById(item.product).populate([
            { path: "variants.price.region", select: "currency" },
            { path: "pricing.region", select: "currency" },
        ]);

        if (!product) {
            throw new Error(`Product not found: ${item.product}`);
        }

        if (product.stock < requestedQty) {
            throw new Error(`Product "${product.name}" is out of stock (available: ${product.stock}, requested: ${requestedQty})`);
        }

        const { unitPrice, regionId: resolvedRegionId, currency } = resolveUnitPrice(product, {
            material: item.material,
            regionId,
        });

        if (orderRegionId && orderRegionId !== resolvedRegionId) {
            throw new Error("All items in one order must be from the same region.");
        }
        orderRegionId = resolvedRegionId;
        orderCurrency = currency;

        itemsPrice += unitPrice * requestedQty;

        verifiedItems.push({
            product: product._id,
            name: product.name,
            material: product.isVariable ? item.material : "",
            colorVariants: item.colorVariants || "",
            price: unitPrice,
            quantity: requestedQty,
            image: product.images?.[0] || item.image || "",
            region: resolvedRegionId,
        });
    }

    return {
        verifiedItems,
        itemsPrice,
        orderRegionId,
        orderCurrency,
    };
};

/**
 * Atomically decrements stock and creates the official Order in MongoDB.
 * IDEMPOTENT: If an order already exists for this gatewayTransactionId, returns the existing order.
 */
export const finalizeOrderFromSuccess = async ({
    checkoutSessionId,
    gatewayTransactionId,
    paymentGateway,
    paymentStatus = "Paid",
}) => {
    // 1. Idempotency check: see if an order is already created with this transaction ID
    if (gatewayTransactionId) {
        const existingOrder = await OrderModel.findOne({ gatewayTransactionId });
        if (existingOrder) {
            console.log(`ℹ️ Order already finalized for transaction ${gatewayTransactionId}: #${existingOrder._id}`);
            return existingOrder;
        }
    }

    // 2. Load the checkout session
    const sessionDoc = await CheckoutSessionModel.findById(checkoutSessionId);
    if (!sessionDoc) {
        throw new Error(`Checkout session ${checkoutSessionId} not found`);
    }

    if (sessionDoc.status === "completed" && sessionDoc.orderId) {
        const existingOrder = await OrderModel.findById(sessionDoc.orderId);
        if (existingOrder) return existingOrder;
    }

    // 3. Atomically decrement inventory stock and create Order in a MongoDB transaction
    const dbSession = await mongoose.startSession();
    dbSession.startTransaction();

    try {
        const verifiedOrderItems = [];

        for (const item of sessionDoc.orderItems) {
            const requestedQty = Number(item.quantity);

            // Atomic stock check and decrement
            const updatedProduct = await ProductModel.findOneAndUpdate(
                {
                    _id: item.product,
                    stock: { $gte: requestedQty },
                },
                {
                    $inc: { stock: -requestedQty },
                },
                {
                    new: true,
                    session: dbSession,
                }
            );

            if (!updatedProduct) {
                throw new Error(`Insufficient stock for product ${item.name || item.product}`);
            }

            verifiedOrderItems.push({
                product: updatedProduct._id,
                name: updatedProduct.name,
                price: item.price,
                quantity: requestedQty,
                image: item.image,
            });
        }

        const createdOrder = await OrderModel.create(
            [
                {
                    user: sessionDoc.user || null,
                    customerDetails: sessionDoc.customerDetails,
                    orderItems: verifiedOrderItems,
                    itemsPrice: sessionDoc.itemsPrice,
                    taxPrice: sessionDoc.taxPrice || 0,
                    shippingPrice: sessionDoc.shippingPrice || 0,
                    totalPrice: sessionDoc.totalPrice,
                    currency: sessionDoc.currency,
                    region: sessionDoc.region,
                    paymentMethod: sessionDoc.paymentMethod,
                    paymentGateway: paymentGateway || sessionDoc.paymentGateway,
                    detectedCountry: sessionDoc.detectedCountry,
                    gatewayTransactionId: gatewayTransactionId || sessionDoc.gatewayTransactionId,
                    paymentStatus,
                    orderStatus: "Processing",
                },
            ],
            { session: dbSession }
        );

        const order = createdOrder[0];

        // Mark checkout session completed
        sessionDoc.status = "completed";
        sessionDoc.orderId = order._id;
        sessionDoc.gatewayTransactionId = gatewayTransactionId || sessionDoc.gatewayTransactionId;
        await sessionDoc.save({ session: dbSession });

        await dbSession.commitTransaction();
        console.log(`✅ Order successfully minted post-payment: #${order._id} for transaction: ${gatewayTransactionId}`);
        return order;
    } catch (error) {
        await dbSession.abortTransaction();
        console.error("❌ Failed to finalize order:", error);
        throw error;
    } finally {
        dbSession.endSession();
    }
};
