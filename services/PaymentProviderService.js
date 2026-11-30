import GeolocationService from "./GeolocationService.js";
import PayFastService from "./PayFastService.js";
import StripeService from "./StripeService.js";
import OrderModel from "../models/OrderSchema.js";
import CheckoutSessionModel from "../models/CheckoutSessionSchema.js";
import { validateAndCalculateItems } from "./OrderService.js";

/**
 * Centralized Payment Provider Selection & Session Preparation Service
 * Automatically assigns and initializes the correct payment gateway
 * (PayFast for Pakistan, Stripe for international) without creating an Order upfront.
 */
class PaymentProviderService {
    /**
     * Determines the payment gateway for an order or customer request
     * @param {string} countryCode - ISO 2-letter country code or country name
     * @returns {"PayFast" | "Stripe"}
     */
    static resolveProvider(countryCode) {
        if (!countryCode) return "PayFast";

        const normalized = countryCode.trim().toUpperCase();
        if (normalized === "PK" || normalized === "PAKISTAN") {
            return "PayFast";
        }
        return "Stripe";
    }

    /**
     * Prepares a checkout payment session (Approach 1)
     * Validates customer details, verifies product stock, computes accurate server-side prices,
     * and initializes the gateway session WITHOUT minting an Order document yet.
     *
     * @param {Object} params
     * @param {Object} params.customerDetails
     * @param {Array}  params.orderItems
     * @param {number} [params.shippingPrice]
     * @param {string} [params.paymentMethod]
     * @param {import('express').Request} params.req
     * @param {string} [params.userMobileNumber]
     * @returns {Promise<Object>}
     */
    static async preparePaymentSession({
        customerDetails,
        orderItems,
        shippingPrice = 0,
        paymentMethod = "Online",
        req,
        userMobileNumber,
    }) {
        if (!customerDetails || !orderItems || orderItems.length === 0) {
            throw new Error("Invalid checkout data. Customer details and items are required.");
        }

        // 1. Validate items, recalculate prices from DB, and check stock availability
        const { verifiedItems, itemsPrice, orderRegionId, orderCurrency } =
            await validateAndCalculateItems(orderItems);

        const safeShippingPrice = Number(shippingPrice) || 0;
        const taxPrice = 0;
        const totalPrice = itemsPrice + safeShippingPrice + taxPrice;

        // 2. Location detection & Provider Resolution
        const detection = await GeolocationService.detectCountry(req);
        const detectedCountry =
            detection.countryCode !== "UNKNOWN"
                ? detection.countryCode
                : customerDetails.country || "PK";

        const resolvedGateway =
            paymentMethod === "COD" ? "COD" : this.resolveProvider(detectedCountry);

        // 3. Create a temporary CheckoutSession document
        const checkoutSession = await CheckoutSessionModel.create({
            user: req.user?._id || null,
            customerDetails,
            orderItems: verifiedItems,
            itemsPrice,
            taxPrice,
            shippingPrice: safeShippingPrice,
            totalPrice,
            currency: orderCurrency,
            region: orderRegionId,
            paymentMethod,
            paymentGateway: resolvedGateway,
            detectedCountry,
            status: "pending",
        });

        const sessionId = checkoutSession._id.toString();

        // 4. Delegate to the appropriate payment provider
        if (resolvedGateway === "PayFast") {
            return await this._initializePayFastSession(checkoutSession, userMobileNumber, sessionId);
        } else if (resolvedGateway === "Stripe") {
            return await this._initializeStripeSession(checkoutSession, sessionId);
        } else {
            // COD case is handled directly in order controller
            return {
                success: true,
                provider: "COD",
                sessionId,
            };
        }
    }

    /**
     * PayFast session initialization (without order)
     */
    static async _initializePayFastSession(sessionDoc, userMobileNumber, sessionId) {
        const basketId = `CHK-${sessionDoc._id.toString().slice(-8).toUpperCase()}`;
        const txnAmount = sessionDoc.totalPrice;
        const currencyCode = "PKR";

        const accessToken = await PayFastService.getAccessToken(basketId, txnAmount, currencyCode);

        const backendUrl = process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 5000}`;
        const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";

        const successUrl = `${backendUrl}/api/payment/payfast/callback?type=success&sessionId=${sessionId}`;
        const failureUrl = `${backendUrl}/api/payment/payfast/callback?type=failure&sessionId=${sessionId}`;
        const checkoutUrl = `${frontendUrl}/checkout`;

        const items = sessionDoc.orderItems.map((item, idx) => ({
            sku: item.product?.toString() || `ITEM-${idx}`,
            name: item.name,
            price: item.price,
            qty: item.quantity,
        }));

        const orderDate = new Date(sessionDoc.createdAt || Date.now())
            .toISOString()
            .replace("T", " ")
            .substring(0, 19);

        const { formPostURL, formFields } = PayFastService.buildFormData({
            token: accessToken,
            basketId,
            txnAmount,
            currencyCode,
            orderDate,
            customerEmail: sessionDoc.customerDetails.email,
            customerMobile: userMobileNumber || sessionDoc.customerDetails.phone,
            txnDesc: `PinacleLuxe Purchase`,
            successUrl,
            failureUrl,
            checkoutUrl,
            items,
        });

        // Store basket ID on checkout session
        sessionDoc.gatewayTransactionId = basketId;
        await sessionDoc.save();

        return {
            success: true,
            provider: "PayFast",
            sessionId,
            formPostURL,
            formFields,
        };
    }

    /**
     * Stripe session initialization (PaymentIntent for Elements without order)
     */
    static async _initializeStripeSession(sessionDoc, sessionId) {
        const amountInCents = Math.round(Number(sessionDoc.totalPrice || 0) * 100);

        if (amountInCents <= 0) {
            throw new Error("Invalid total amount for Stripe payment intent");
        }

        const paymentIntent = await StripeService.createPaymentIntent({
            orderId: sessionId,
            orderNumber: sessionId,
            amountInCents,
            customerEmail: sessionDoc.customerDetails?.email,
            currency: "usd",
        });

        sessionDoc.gatewayTransactionId = paymentIntent.id;
        await sessionDoc.save();

        return {
            success: true,
            provider: "Stripe",
            sessionId,
            clientSecret: paymentIntent.client_secret,
            paymentIntentId: paymentIntent.id,
        };
    }

    /**
     * Backward compatibility method for existing endpoints
     */
    static async initializePayment({ orderId, req, userMobileNumber }) {
        const order = await OrderModel.findById(orderId);
        if (!order) {
            throw new Error("Order not found");
        }
        if (order.paymentStatus === "Paid") {
            throw new Error("Order is already paid");
        }

        const detection = await GeolocationService.detectCountry(req);
        const detectedCountry = detection.countryCode !== "UNKNOWN"
            ? detection.countryCode
            : (order.customerDetails?.country || "PK");

        const resolvedGateway = this.resolveProvider(detectedCountry);
        order.paymentGateway = resolvedGateway;
        order.paymentMethod = "Online";
        order.detectedCountry = detectedCountry;
        await order.save();

        if (resolvedGateway === "PayFast") {
            const basketId = `ORD-${order._id.toString().slice(-8).toUpperCase()}`;
            const accessToken = await PayFastService.getAccessToken(basketId, order.totalPrice, "PKR");
            const backendUrl = process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 5000}`;
            const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
            const orderDate = new Date().toISOString().replace("T", " ").substring(0, 19);

            const { formPostURL, formFields } = PayFastService.buildFormData({
                token: accessToken,
                basketId,
                txnAmount: order.totalPrice,
                currencyCode: "PKR",
                orderDate,
                customerEmail: order.customerDetails.email,
                customerMobile: userMobileNumber || order.customerDetails.phone,
                txnDesc: `PinacleLuxe Order #${order._id}`,
                successUrl: `${backendUrl}/api/payment/payfast/callback?type=success`,
                failureUrl: `${backendUrl}/api/payment/payfast/callback?type=failure`,
                checkoutUrl: `${frontendUrl}/checkout`,
                items: order.orderItems.map((item, idx) => ({
                    sku: item.product?.toString() || `ITEM-${idx}`,
                    name: item.name,
                    price: item.price,
                    qty: item.quantity,
                })),
            });

            return { success: true, provider: "PayFast", orderId: order._id, formPostURL, formFields };
        } else {
            const amountInCents = Math.round(Number(order.totalPrice || 0) * 100);
            const paymentIntent = await StripeService.createPaymentIntent({
                orderId: order._id.toString(),
                orderNumber: order._id.toString(),
                amountInCents,
                customerEmail: order.customerDetails?.email,
                currency: "usd",
            });
            order.gatewayTransactionId = paymentIntent.id;
            await order.save();

            return {
                success: true,
                provider: "Stripe",
                orderId: order._id,
                clientSecret: paymentIntent.client_secret,
                paymentIntentId: paymentIntent.id,
            };
        }
    }
}

export default PaymentProviderService;
