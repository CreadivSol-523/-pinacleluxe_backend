import express from "express";
import { adminLogin, adminLogout, adminSignup } from "../controllers/AdminAuthController.js";
import AccessMiddleware from "../middlewares/AccessMiddleware.js";
import AuthMiddleware from "../middlewares/AuthMiddleware.js";

const router = express.Router();

router.post("/signup", adminSignup);

router.get("/verify", AuthMiddleware, AccessMiddleware(["Admin"]), (req, res) => {
   res.status(200).json({ success: true, role: req.user.role });
});

router.post("/login", adminLogin);
router.post("/logout", adminLogout);

export default router;
