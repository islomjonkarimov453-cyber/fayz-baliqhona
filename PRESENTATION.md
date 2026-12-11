# Fayz Fish House — Website / Product Description in 3 Languages
# Fayz baliqxonasi — sayt tavsifi (3 tilda)
# 网站介绍（三种语言）/ 사이트 소개 (3개 언어)

---

## 1. ENGLISH

# Fayz Fish House — Restaurant Order & Management System

### Overview
Fayz Fish House is a complete digital ordering and management system built for a fish restaurant. It replaces paper order slips and manual calculations with a single web platform and a mobile app, covering the entire journey of an order — from taking the order at the table, to the kitchen, to printing the receipt and tracking daily profit. Everyone works from one shared, real-time database, so the waiter, the cook and the manager always see the same up-to-date information.

### Who uses it
The system has three role-based interfaces:
- **Waiter** — takes orders at the tables and issues receipts.
- **Cook** — receives orders in the kitchen and marks them as ready.
- **Admin (manager)** — sets prices, tracks stock, and views reports.

Each user logs in with a personal account and is locked to their own page, so nobody can change data outside their responsibility.

### Key features

**1. Order taking (Waiter)**
- 7 dining rooms plus "Saboy" takeout/orders, which can be linked to a room and include a delivery address.
- 5 fish types (sazan, white fish, Bukhara fish, snakehead, amur). The manager enters each whole fish with its exact weight, and the waiter picks from the available weighed fish — no guesswork.
- Preparation details: with/without onion, whole fish or cut into pieces.
- Extra items: bread, sauce, Fanta, Cola and tabaka.
- One tap sends the order to the kitchen.

**2. Kitchen workflow (Cook)**
- New tickets appear instantly with a sound alert; the cook accepts them and marks "Fish is cooked."
- The waiter immediately gets a "fish is ready" notification and acknowledges it.
- Delivery/takeout tickets show the address, which can be edited right in the kitchen screen.

**3. Billing & receipts**
- Automatic calculation: food total + 10% service fee (0 for takeout) + 5,000 so'm delivery fee for takeout with delivery.
- A neatly formatted receipt is generated and printed on a thermal printer (58 or 80 mm paper), including restaurant name, receipt number, date, room, address, items, totals and phone number.
- Receipts can be reprinted at any time from the sales history.

**4. Admin & reports**
- Edit selling prices, purchase (cost) prices, stock, service percentage, and fish weights.
- Real-time reports: revenue, service fees, number of receipts, fish sold in kg, busy rooms and net profit.
- Fish inventory: sold / remaining / total by fish type; other products: bread, sauce, drinks, tabaka.
- Sales history with "today / last 7 days / all" filters and a custom date picker; printable summary and inventory reports.
- "Close day" and data reset tools; sales older than 10 days are cleaned up automatically.

**5. Mobile app & API**
- A Flutter mobile app with three separate role-based APKs (admin, waiter, cook), auto-syncing with the server every 2 seconds and working with saved data when the connection is slow.
- A versioned REST API (Django REST Framework) is available for integrations, plus a web admin panel for direct database management.

### Technology
Built with Django 6 and Django REST Framework, SQLite/PostgreSQL database, a Flutter mobile client, and thermal-printer support (local print agent with browser/server fallback). Deployed at fayz-baliqhona.uz, with prices in so'm (UZS) and the Asia/Tashkent timezone.

### In short
Fayz Fish House makes the whole restaurant workflow fast, accurate and transparent: orders reach the kitchen instantly, customers are billed correctly, managers see profit in real time, and every receipt is printed automatically. It reduces mistakes, saves time, and gives the owner full control of the business from any phone or computer.

---

## 2. 中文 (CHINESE)

# Fayz 鱼馆 —— 餐厅点单与管理系统

### 简介
Fayz 鱼馆是一套专为鱼餐厅打造的完整数字化点单与管理系统。它用统一的网页平台和手机应用取代纸质点单和手工算账，覆盖订单的完整流程：从餐桌点单、厨房制作，到打印小票和每日利润统计。所有角色共用一个实时数据库，服务员、厨师和管理员看到的始终是最新的数据。

### 使用者
系统提供三个按角色划分的界面：
- **服务员** —— 在餐桌点单、结账并打印小票。
- **厨师** —— 在厨房接收订单并标记为“已做好”。
- **管理员（经理）** —— 设置价格、管理库存、查看报表。

每个用户用自己的账号登录，且只能进入自己的页面，无法修改职责之外的数据。

### 主要功能

**1. 点单（服务员端）**
- 7 个就餐包间，另有“Saboy”外带/外送订单，可关联包间并填写送餐地址。
- 5 种鱼类（鲤鱼、白鱼、布哈拉鱼、黑鱼、阿穆尔鱼）。经理录入每条整鱼的精确重量，服务员从现有库存中挑选，无需估算。
- 可注明做法：加/不加洋葱、整条或切块。
- 其他商品：面包、酱料、芬达、可乐和 tabaka。
- 一键即可把订单发送到厨房。

**2. 厨房流程（厨师端）**
- 新订单即时出现并伴随提示音；厨师接单后点击“鱼已做好”。
- 服务员会立刻收到“鱼已做好”的提醒并确认。
- 外带/外送订单显示地址，可在厨房界面直接修改。

**3. 结账与小票**
- 自动计算：菜品金额 + 10% 服务费（外带订单免收）+ 外送费 5,000 苏姆。
- 生成格式整齐的小票，并通过热敏打印机打印（58 或 80 毫米纸宽），内容包含店名、小票号、日期、包间、地址、菜品、金额和电话。
- 可随时从销售记录中重打小票。

**4. 管理与报表**
- 修改售价、进价、库存、服务费比例和鱼的重量。
- 实时报表：营业额、服务费、小票数量、售鱼公斤数、占用包间数和净利润。
- 鱼类库存：按种类显示已售 / 剩余 / 合计；其他商品：面包、酱料、饮料、tabaka。
- 销售记录支持“今天 / 近 7 天 / 全部”筛选和自定义日期；可打印汇总表和库存表。
- 提供“日结”和数据重置功能；超过 10 天的销售记录自动清理。

**5. 手机应用与 API**
- Flutter 手机应用提供三个独立的角色版 APK（管理员、服务员、厨师），每 2 秒与服务器自动同步，网络不佳时使用本地保存的数据。
- 提供基于 Django REST Framework 的 REST API 便于对接，另有网页管理后台可直接管理数据库。

### 技术
基于 Django 6 和 Django REST Framework，使用 SQLite/PostgreSQL 数据库、Flutter 手机客户端，并支持热敏打印（本地打印代理，失败时自动回退到浏览器/服务器）。部署于 fayz-baliqhona.uz，货币为苏姆（UZS），时区为亚洲/塔什干。

### 总结
Fayz 鱼馆让餐厅的全部流程变得快速、准确、透明：订单秒达厨房，结账分毫不差，经理实时掌握利润，每张小票自动打印。它减少错误、节省时间，让老板通过任意手机或电脑即可全面掌控生意。

---

## 3. 한국어 (KOREAN)

# Fayz 생선 전문점 — 주문 및 매장 관리 시스템

### 개요
Fayz 생선 전문점은 생선 식당을 위해 만든 완전한 디지털 주문·관리 시스템입니다. 종이 주문서와 수동 계산을 통합 웹 플랫폼과 모바일 앱으로 대체하며, 테이블 주문부터 주방 조리, 영수증 출력, 일일 수익 집계까지 주문의 전 과정을 관리합니다. 모든 담당자가 하나의 실시간 데이터베이스를 사용하므로 웨이터, 주방장, 관리자는 항상 최신 정보를 확인합니다.

### 사용자
시스템은 역할별로 세 가지 화면을 제공합니다:
- **웨이터** — 테이블에서 주문을 받고 계산서를 발행합니다.
- **주방장(요리사)** — 주방에서 주문을 받아 조리 완료로 표시합니다.
- **관리자(매니저)** — 가격을 설정하고 재고를 관리하며 보고서를 확인합니다.

각 사용자는 개인 계정으로 로그인하며 자신의 화면에만 접근할 수 있어, 담당 범위 밖의 데이터를 수정할 수 없습니다.

### 주요 기능

**1. 주문 받기 (웨이터)**
- 7개의 식사실과 별도의 "Saboy" 포장/배달 주문(룸에 연결 가능, 배달 주소 입력 가능).
- 5종의 생선(잉어, 흰 생선, 부하라 생선, 뱀장어/메기, 아무르 생선). 관리자가 각 생선의 정확한 무게를 입력하면 웨이터는 재고에 있는 생선을 선택하므로 추측이 필요 없습니다.
- 조리 방법 지정: 양파 넣기/빼기, 통째로/토막 내기.
- 추가 상품: 빵, 소스, 환타, 콜라, tabaka.
- 한 번의 터치로 주문이 주방으로 전달됩니다.

**2. 주방 운영 (주방장)**
- 새 주문이 알림음과 함께 즉시 표시되고, 주방장이 접수한 뒤 "생선 완료"를 누릅니다.
- 웨이터에게 "생선이 준비되었습니다" 알림이 즉시 전송되고 확인합니다.
- 포장/배달 주문에는 주소가 표시되며 주방 화면에서 바로 수정할 수 있습니다.

**3. 결제 및 영수증**
- 자동 계산: 음식 금액 + 서비스료 10%(포장 주문은 면제) + 배달비 5,000 숨.
- 깔끔한 형식의 영수증을 생성하여 열전사 프린터(58 또는 80mm 용지)로 출력합니다. 매장명, 영수증 번호, 날짜, 룸, 주소, 품목, 합계, 전화번호가 포함됩니다.
- 판매 기록에서 언제든 영수증을 다시 출력할 수 있습니다.

**4. 관리 및 보고서**
- 판매가, 원가, 재고, 서비스료 비율, 생선 무게를 수정합니다.
- 실시간 보고서: 매출, 서비스료, 영수증 수, 판매 생선 kg, 사용 중인 룸, 순이익.
- 생선 재고: 종류별 판매 / 잔여 / 합계; 기타 상품: 빵, 소스, 음료, tabaka.
- 판매 내역은 "오늘 / 최근 7일 / 전체" 필터와 날짜 선택을 지원하며, 요약 및 재고 보고서를 출력할 수 있습니다.
- "일 마감" 및 데이터 초기화 기능을 제공하며, 10일이 지난 판매 기록은 자동으로 정리됩니다.

**5. 모바일 앱 및 API**
- Flutter 모바일 앱을 역할별 APK 3종(관리자, 웨이터, 주방장)으로 제공하며, 2초마다 서버와 자동 동기화되고 연결이 불안정할 때는 저장된 데이터로 동작합니다.
- Django REST Framework 기반 REST API를 제공하여 외부 연동이 가능하며, 웹 관리자 페이지에서 데이터베이스를 직접 관리할 수 있습니다.

### 기술
Django 6 및 Django REST Framework로 구축되었으며 SQLite/PostgreSQL 데이터베이스, Flutter 모바일 클라이언트, 열전사 프린터 지원(로컬 프린트 에이전트, 실패 시 브라우저/서버 대체)을 사용합니다. fayz-baliqhona.uz에 배포되어 있고 통화는 숨(UZS), 시간대는 아시아/타슈켄트입니다.

### 요약
Fayz 생선 전문점은 매장의 모든 흐름을 빠르고 정확하게 만듭니다. 주문은 즉시 주방에 전달되고, 계산은 정확하며, 관리자는 수익을 실시간으로 확인하고, 모든 영수증은 자동으로 출력됩니다. 실수를 줄이고 시간을 절약하며, 사장님은 어떤 휴대폰이나 컴퓨터에서든 매장을 완전히 관리할 수 있습니다.
