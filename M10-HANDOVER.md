# M10 — Handover cho Liam: đưa "CRM Agent Việt" lên TestFlight / App Store

Phần code đã xong (icon, splash, app.json, `eas.json`, sửa N7). Dưới đây là các bước
**chỉ Liam làm được** trên Mac / iPhone / dashboard. Không gửi key, mật khẩu, file `.p8`
qua chat — đặt thẳng vào nơi nó thuộc về.

Thông số cố định: Bundle ID `com.crmagent.app` · scheme `crmagent` · tên "CRM Agent Việt" ·
IAP Product ID `com.crmagent.app.membership` ($9.99/tháng) · backend
`https://web-production-2342a3ff.up.railway.app` · repo `liamphanusa/crm-mobile`.

## Thứ tự và bước chặn nhau

```
C (eas init + build) ──► D (APNs + push thật)
C (bundle ID có sau build đầu) ──► E1 (tạo app record) ──► A (tạo IAP) ──┐
B (API key IAP → Railway) ────────────┼──► F (test mua sandbox)
C ──► E2 (submit TestFlight) ─────────┘
G (supportsTablet) — làm trước C nếu muốn đổi, vì đổi là phải build lại
```
- Không test mua thật được trước khi **A + B** xong (và có build từ C).
- Không có push thật trước khi **C + D** xong.
- Không submit TestFlight trước khi **E** xong (E1 tạo record, E2 điền thông tin + submit).
- **A phải sau E1**: gói đăng ký chỉ tạo được bên trong app record đã có.
- Nên chốt **G** trước khi build lần đầu.

---

## Chuẩn bị 1 lần (trên Mac)
```bash
git clone https://github.com/liamphanusa/crm-mobile.git && cd crm-mobile
npm install
npm install -g eas-cli
eas login        # đăng nhập tài khoản Expo (tạo free tại expo.dev nếu chưa có)
```
Kết quả mong đợi: `eas whoami` in ra username Expo của anh.

## G. Quyết định `supportsTablet` (làm trước C)
Hiện `app.json` → `ios.supportsTablet: false`: app chỉ dành iPhone, trên iPad chạy khung
iPhone phóng to (chế độ tương thích). Giữ `false` là mặc định an toàn: không cần ảnh
chụp iPad cho App Store, giao diện đã thiết kế cho iPhone.
Chọn `true` nếu muốn app chạy native toàn màn hình iPad — khi đó App Store **bắt buộc**
thêm ảnh chụp iPad 13" và layout chưa được kiểm trên iPad.
→ Đề xuất: **giữ `false`** cho bản v1. Muốn bật: sửa `ios.supportsTablet` thành `true`
trong `app.json` rồi báo em kiểm layout iPad trước khi build.

## C. `eas init` + build
Làm trong thư mục `crm-mobile`:
```bash
eas init                       # tạo project trên Expo, ghi extra.eas.projectId vào app.json
git diff app.json              # xác nhận có "extra": {"eas": {"projectId": "…"}}
git add app.json && git commit -m "EAS projectId" && git push
```
(Nếu `eas init` không tự ghi, copy projectId nó in ra vào `app.json` → `expo.extra.eas.projectId`.)
Ý nghĩa: **không có projectId thì app không đăng ký được push** (code M8 bỏ qua an toàn, không
lỗi). Có projectId xong, lần mở app đăng nhập kế tiếp sẽ đăng ký token.

Build bản cài được lên iPhone (cần Apple Developer đăng nhập khi `eas` hỏi, để tự tạo
certificate / provisioning / đăng ký bundle ID):
```bash
eas device:create                                   # đăng ký UDID iPhone (làm theo hướng dẫn trên màn hình)
eas build --platform ios --profile preview          # bản nội bộ, cài trực tiếp qua link
```
Kết quả mong đợi: build xong (~15–30 phút) và có link/QR cài; mở link trên iPhone để cài.
Gói này dùng được cho test push (D). Bản gửi TestFlight là profile `production` ở bước E2.
(Không dùng Expo Go: Expo Go không nhận push và không chạy IAP.)

## D. APNs key + kiểm tra push thật (sau C)
1. APNs key do EAS tạo/quản lý: lần `eas build` đầu, khi hỏi *"Set up push notifications"*
   chọn **Yes**. Kiểm tra / tạo lại:
   ```bash
   eas credentials --platform ios      # chọn production hoặc preview → Push Notifications: Manage your Apple Push Notifications service key
   ```
2. Cài build trên iPhone, đăng nhập đúng tài khoản tenant, **cho phép thông báo** khi app hỏi.
3. Đặt một lịch hẹn mới cho tenant đó từ web (trang đặt lịch / CRM web).
4. Kết quả mong đợi: iPhone nhận push; bấm vào → app mở đúng chi tiết lịch hẹn vừa đặt
   (cả khi app đang tắt hẳn). Bấm xong, mở lại app bình thường → **không** nhảy vào lịch cũ lần nữa
   (đó là N7 đã sửa).
5. Không có push? Kiểm tra: Cài đặt iPhone → Thông báo → CRM Agent Việt đang bật; `app.json`
   có projectId; build được tạo **sau** khi có projectId.

## E. App Store Connect: tạo record, thông tin, TestFlight
**E1 — tạo app record (làm sớm, chặn A):** appstoreconnect.apple.com → My Apps → **+** → New App:
Platform iOS · Name "CRM Agent Việt" · Primary Language Vietnamese · Bundle ID `com.crmagent.app`
(đã xuất hiện sau lần `eas build` đầu ở C; nếu chưa có, build trước) · SKU `crm-agent`.

**E2 — thông tin cửa hàng (gợi ý để anh duyệt/sửa):**
- Tên: `CRM Agent Việt` · Phụ đề: `Khách, lịch hẹn, gọi AI` (23/30 ký tự)
- Mô tả (VI): "CRM Agent Việt giúp bạn quản lý khách hàng, pipeline bảo hiểm và bất động sản, lịch hẹn và
  cuộc gọi của trợ lý AI ngay trên iPhone. Nhận thông báo khi có lịch hẹn mới, bấm là mở đúng lịch.
  Đăng ký được dùng thử miễn phí 7 ngày; sau đó $9.99/tháng qua Apple, hủy bất cứ lúc nào trong Cài đặt Apple ID."
- Description (EN): "CRM Agent Viet lets you manage contacts, insurance and real-estate pipelines,
  appointments and AI call logs from your iPhone. Get a push when a booking arrives and tap to open it.
  Sign up for a free 7-day trial, then $9.99/month via Apple; cancel anytime in your Apple ID settings."
- Từ khóa (≤100 ký tự): `CRM,khách hàng,lịch hẹn,bảo hiểm,bất động sản,môi giới,pipeline,AI,cuộc gọi`
- Ảnh chụp màn hình iPhone (bắt buộc, 6.9" hoặc 6.5"): chụp từ build trên máy thật — Liên hệ, Pipeline,
  Lịch hẹn, Cuộc gọi, Cài đặt.
- Privacy Policy URL + Support URL: **bắt buộc** — dùng trang của web CRM nếu đã có; em chưa xác minh URL
  nào tồn tại, anh cung cấp URL thật.
- App Privacy: dữ liệu thu thập — email, tên, số điện thoại, dữ liệu liên hệ khách (do người dùng nhập),
  liên kết với tài khoản, không dùng để theo dõi.
- Export compliance: đã khai `ITSAppUsesNonExemptEncryption: false` trong app.json (chỉ HTTPS chuẩn).

**E3 — submit TestFlight nội bộ:**
```bash
eas build --platform ios --profile production      # bản store, tự tăng build number
eas submit --platform ios --latest                 # đẩy lên App Store Connect (hỏi đăng nhập Apple / tạo API key)
```
Kết quả mong đợi: sau ~10–30 phút xử lý, build hiện ở App Store Connect → TestFlight. Thêm anh vào
Internal Testing (Users and Access → vai trò Admin/App Manager tự có) → cài qua app TestFlight trên iPhone.
Gửi App Review thật sự (public) làm sau F, khi IAP đã được Apple duyệt cùng bản.

## A. Tạo IAP $9.99/tháng (sau E1)
App Store Connect → app CRM Agent Việt → **Subscriptions** (Monetization):
1. Create Subscription Group, tên `CRM Agent Membership`.
2. Create Subscription: Reference name `Membership`, **Product ID `com.crmagent.app.membership`**
   (phải đúng từng ký tự), Duration **1 Month**.
3. Subscription Prices → **$9.99** (USD).
4. App Store Localization: thêm Tiếng Việt + English (tên hiển thị + mô tả ngắn).
5. Review Information: ảnh chụp màn hình **màn Thanh toán của app** + ghi chú review.
6. Trạng thái phải về *Ready to Submit* — bản đầu tiên gửi cùng phiên bản app.
Chặn: không có A thì nút mua trong app không tìm thấy sản phẩm.
Lưu ý: **không tạo introductory offer trên Apple** — 7 ngày dùng thử là của server khi đăng ký
tài khoản (đăng ký xong dùng ngay, không cần thẻ; hết 7 ngày mới phải mua qua Apple). Gói Apple
chỉ thu $9.99/tháng, không có thêm đợt miễn phí nào — đúng như mô tả cửa hàng ở E2.

## B. Apple API key cho server xác thực giao dịch
1. App Store Connect → **Users and Access → Integrations → In-App Purchase** → tạo key.
2. Tải file `.p8` — **chỉ tải được 1 lần**. Ghi Key ID và Issuer ID.
3. Railway → project backend → Variables, thêm 3 biến (dán thẳng trên dashboard, KHÔNG gửi qua chat):
   - `APPLE_IAP_KEY_ID` = Key ID
   - `APPLE_IAP_KEY_ISSUER_ID` = Issuer ID
   - `APPLE_IAP_KEY_P8` = nội dung file `.p8` (dán nguyên văn, hoặc thay xuống dòng bằng `\n`)
4. Chờ Railway redeploy xong.
Kiểm tra: trước khi đặt 3 biến, `POST /api/billing/apple-verify` trả **503 "chưa cấu hình"** (an toàn,
không kích hoạt sai); sau khi đặt, mua sandbox ở F phải ra "Đã kích hoạt".

## F. Test mua sandbox + toàn bộ luồng trên iPhone thật (sau A + B + build)
1. App Store Connect → Users and Access → **Sandbox → Testers** → tạo Sandbox Apple Account (email chưa dùng
   cho Apple ID thật).
2. iPhone: nếu chưa thấy mục **Developer** trong Cài đặt, bật **Developer Mode** trước
   (Cài đặt → Quyền riêng tư & Bảo mật → Developer Mode → khởi động lại máy; nút này chỉ
   hiện sau khi iPhone đã cài build ký bởi developer / ghép với Mac qua Xcode). Với bản
   TestFlight: đăng xuất **Media & Purchases** trước (Cài đặt → tài khoản Apple →
   Media & Purchases → Đăng xuất — vẫn giữ đăng nhập iCloud), rồi vào
   Cài đặt → Developer → **Sandbox Apple Account** → đăng nhập tài khoản vừa tạo.
   (Bản TestFlight luôn chạy sandbox cho IAP. Nếu vẫn chưa thấy mục Sandbox Apple Account,
   thử mua một lần trong app rồi kiểm tra lại — theo tài liệu Apple, mục này chỉ xuất hiện
   sau lần thử mua đầu tiên trong app ký bởi developer.) Xcode + `storekit/CRMAgent.storekit`
   chỉ dùng khi chạy từ Xcode/simulator.
3. Trong app: Cài đặt → Gói & thanh toán → mua gói → xác nhận bằng tài khoản sandbox.
   Mong đợi: gói chuyển "Đang hoạt động"; thử **Khôi phục giao dịch** cũng ra đúng; mở **Customer Portal** được.
   (Sandbox gia hạn nhanh: 1 tháng ≈ 5 phút.)
4. Chạy lướt M1–M9 trên máy thật: đăng nhập/đăng xuất, Liên hệ (thêm/sửa/tìm), Pipeline (đổi stage),
   Lịch hẹn (xem lịch trống), Cuộc gọi AI, Cài đặt (sửa giờ, chọn logo từ thư viện ảnh, bật lại quyền push).
   Báo em bất kỳ chỗ nào lạ, kèm ảnh chụp.

## Còn nợ / lưu ý
- Chưa có App Store Server Notifications V2: gói Apple hết hạn/hoàn tiền server chưa tự hạ tenant (ghi nhận từ M7).
- `extra.eas.projectId` cố ý để trống trong repo đến khi anh chạy `eas init` (C) — không có giá trị giả.
- Chưa kiểm trên thiết bị thật: chọn logo từ thư viện ảnh, mở Cài đặt iPhone từ app, push thật (tất cả nằm ở D/F).
