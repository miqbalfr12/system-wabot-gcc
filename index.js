require("dotenv").config();
const {Client, LocalAuth, MessageMedia} = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const express = require("express");
const http = require("http");
const socketIO = require("socket.io");
const qrcodeWeb = require("qrcode");
const path = require("path");

const PORT = process.env.PORT || 1307;
const app = express();
const server = http.createServer(app);
const io = socketIO(server);

// State untuk menyimpan QR code terbaru dan status
let recentQR = "";
let clientStatus = "Connecting...";

app.use(express.json({limit: "50mb"}));
app.use(express.urlencoded({extended: true, limit: "50mb"}));

// Serve static assets and HTML
app.get("/", (req, res) => {
 res.sendFile(path.join(__dirname, "source", "html", "index.html"));
});

app.get("/gcc_logo.png", (req, res) => {
 res.sendFile(path.join(__dirname, "source", "img", "gcc_logo.png"));
});

app.get("/styles.css", (req, res) => {
 res.sendFile(path.join(__dirname, "source", "css", "styles.css"));
});

const client = new Client({
 authStrategy: new LocalAuth(),
 puppeteer: {
  handleSIGINT: false,
  args: [
   "--no-sandbox",
   "--disable-setuid-sandbox",
   "--disable-dev-shm-usage",
   "--disable-accelerated-2d-canvas",
   "--no-first-run",
   "--no-zygote",
   '--single-process', // Opsional, menghemat RAM di VPS
   "--disable-gpu",
  ],
 },
});

client.on("qr", (qr) => {
 console.log("=== SCAN QR CODE DI BAWAH INI ===");
 qrcode.generate(qr, {small: true});

 // Emit QR via socket.io
 qrcodeWeb.toDataURL(qr, (err, url) => {
  recentQR = url;
  clientStatus = "Scan QR Code please";
  io.emit("qr", recentQR);
  io.emit("message", clientStatus);
 });
});

client.on("ready", () => {
 console.log("WhatsApp Client sudah SIAP dan TERHUBUNG!");
 clientStatus = "Whatsapp is ready!";
 io.emit("ready", "/gcc_logo.png");
 io.emit("message", clientStatus);
});

client.on("authenticated", () => {
 clientStatus = "Whatsapp is authenticated!";
 recentQR = "";
 io.emit("message", clientStatus);
});

client.on("auth_failure", function () {
 clientStatus = "Auth failure, restarting...";
 io.emit("message", clientStatus);
});

client.on("disconnected", (reason) => {
 clientStatus = "Whatsapp is disconnected!";
 io.emit("message", clientStatus);
 client.destroy();
 client.initialize();
});

// client.on("message", async (msg) => {
//  console.log(`[Info] Pesan diterima dari ${msg.from}: ${msg.body}`);
//  if (msg.body === "!wagid") {
//   if (msg.from.endsWith("@g.us")) {
//    msg.reply(`ID Grup ini adalah:\n> ${msg.from}`);
//    console.log(`[Info] Seseorang mengecek ID Grup: ${msg.from}`);
//   } else {
//    msg.reply("Perintah ini hanya bisa digunakan di dalam grup.");
//   }
//  }
// });

client.on("message", (msg) => {
 if (msg.body == "!ping") {
  msg.reply("pong");
 }
 if (msg.body == "!wagid") {
  msg.reply(`ID Grup ini adalah:\n> ${msg.from}`);
  console.log(`[Info] Seseorang mengecek ID Grup: ${msg.from}`);
 }
});

const API_KEY = process.env.WABOT_API_KEY || "WABOT_RAHASIA_123";

app.post("/webhook-kirim", async (req, res) => {
 const apiKey = req.headers["x-api-key"];

 console.log(API_KEY);
 console.log(
  `[Info] Menerima request dari IP: ${req.ip} dengan API Key: ${apiKey}`,
 );

 if (apiKey !== API_KEY) {
  console.warn(`[Security] Unauthorized access attempt with IP: ${req.ip}`);
  return res
   .status(401)
   .json({success: false, error: "Unauthorized: Invalid API Key"});
 }

 const {nomor, pesan, file} = req.body;

 if (!nomor || !pesan) {
  return res
   .status(400)
   .json({success: false, error: "Nomor dan pesan wajib diisi!"});
 }

 if (!client || clientStatus !== "Whatsapp is ready!") {
  return res
   .status(403)
   .json({success: false, error: "WhatsApp Client belum siap. Pastikan sudah scan QR dan terhubung."});
 }

 try {
  let chatId = "";
  let inputNomor = nomor.toString().trim();

  // Cek apakah ini ID Grup (berakhiran @g.us)
  if (inputNomor.endsWith("@g.us")) {
   chatId = inputNomor;
   // Catatan: isRegisteredUser biasanya gagal untuk grup, jadi kita skip pengecekan
  } else {
   let cleanNumber = inputNomor.replace(/\D/g, "");
   if (cleanNumber.startsWith("0")) {
    cleanNumber = "62" + cleanNumber.slice(1);
   }
   chatId = cleanNumber + "@c.us";

   const isRegistered = await client.isRegisteredUser(chatId);
   if (!isRegistered) {
    console.log(
     "[Peringatan] Nomor " + cleanNumber + " tidak terdaftar di WhatsApp.",
    );
    return res
     .status(404)
     .json({success: false, error: "Nomor tidak terdaftar di WhatsApp."});
   }
  }

  if (file && file.data) {
   const media = new MessageMedia(
    file.mimetype,
    file.data,
    file.filename || "document.pdf",
   );
   await client.sendMessage(chatId, media, {caption: pesan});
   console.log("[Berhasil] Pesan dan File terkirim ke " + chatId);
  } else {
   await client.sendMessage(chatId, pesan);
   console.log("[Berhasil] Pesan terkirim ke " + chatId);
  }

  return res
   .status(200)
   .json({success: true, message: "Pesan berhasil dikirim!"});
 } catch (error) {
  console.error("[Error] Gagal mengirim pesan:", error.message);
  return res.status(500).json({success: false, error: error.message});
 }
});

io.on("connection", function (socket) {
 socket.emit("message", clientStatus);
 if (recentQR) {
  socket.emit("qr", recentQR);
 }
});

client.initialize();
server.listen(PORT, () => {
 console.log("Server API berjalan lokal di http://localhost:" + PORT);
});
