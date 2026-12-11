CREATE TABLE IF NOT EXISTS EmployeeHandbookProgress (
    employee_id TEXT PRIMARY KEY,
    handbook_id TEXT,
    current_page INTEGER,
    completion_percentage REAL,
    reading_time INTEGER,
    completed INTEGER,
    last_opened TEXT,
    pages_viewed TEXT
  );

CREATE TABLE IF NOT EXISTS checklists (
    id TEXT PRIMARY KEY, -- "opening-STORE-YYYY-MM-DD" or "closing-STORE-YYYY-MM-DD"
    type TEXT, -- "opening" or "closing"
    store TEXT,
    date TEXT,
    progress INTEGER,
    completed INTEGER,
    items TEXT, -- JSON string (array of indices checked)
    photo TEXT -- Base64 image string
  );

CREATE TABLE IF NOT EXISTS employees (
    id TEXT PRIMARY KEY,
    name TEXT,
    role TEXT,
    mobile TEXT,
    shiftStart TEXT,
    roleKey TEXT,
    password TEXT,
    status TEXT,
    store TEXT,
    activePunch TEXT, -- JSON string
    history TEXT, -- JSON string
    salary REAL DEFAULT 0
  );

CREATE TABLE IF NOT EXISTS eod_reports (
    id TEXT PRIMARY KEY, -- "eod-STORE-YYYY-MM-DD"
    store TEXT,
    date TEXT,
    sales REAL,
    expenses REAL,
    cash REAL,
    upi REAL,
    card REAL,
    orders INTEGER,
    submittedBy TEXT,
    submittedAt TEXT
  );

CREATE TABLE IF NOT EXISTS expenses (
    id TEXT PRIMARY KEY,
    category TEXT,
    amount REAL,
    date TEXT,
    store TEXT,
    description TEXT
  , paymentMethod TEXT DEFAULT 'Cash');

CREATE TABLE IF NOT EXISTS handbook (
    id TEXT PRIMARY KEY,
    title TEXT,
    file_name TEXT,
    file_url TEXT,
    file_type TEXT,
    total_pages INTEGER,
    upload_date TEXT,
    uploaded_by TEXT,
    version TEXT,
    is_active INTEGER,
    chapters TEXT
  );

CREATE TABLE IF NOT EXISTS inventory (
    id TEXT PRIMARY KEY,
    label TEXT,
    category TEXT,
    stock INTEGER,
    unit TEXT,
    reorder INTEGER,
    unitCost REAL,
    expiryDate TEXT,
    store TEXT,
    status TEXT,
    openingStock INTEGER DEFAULT 0,
    closingStock INTEGER DEFAULT 0
  );

CREATE TABLE IF NOT EXISTS inventory_consumption (
    id TEXT PRIMARY KEY,
    orderId TEXT,
    storeId TEXT,
    menuItemId TEXT,
    recipeId TEXT,
    recipeVersion INTEGER,
    soldQuantity REAL,
    ingredientId TEXT,
    recipeQuantity REAL,
    actualConsumptionQuantity REAL,
    unit TEXT,
    timestamp TEXT,
    source TEXT,
    status TEXT,
    referenceTransactionId TEXT
  );

CREATE TABLE IF NOT EXISTS inventory_item_suppliers (
    itemId TEXT,
    supplierId TEXT,
    isDefault INTEGER DEFAULT 0,
    unitCost REAL,
    PRIMARY KEY (itemId, supplierId),
    FOREIGN KEY (itemId) REFERENCES inventory(id) ON DELETE CASCADE,
    FOREIGN KEY (supplierId) REFERENCES suppliers(id) ON DELETE CASCADE
  );

CREATE TABLE IF NOT EXISTS inventory_ledger (
    id TEXT PRIMARY KEY,
    itemId TEXT,
    storeId TEXT,
    transactionType TEXT,
    qty REAL,
    unit TEXT,
    reason TEXT,
    timestamp TEXT,
    referenceId TEXT
  );

CREATE TABLE IF NOT EXISTS leave_requests (
    id TEXT PRIMARY KEY,
    empId TEXT,
    name TEXT,
    store TEXT,
    date TEXT,
    reason TEXT,
    status TEXT
  );

CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    title TEXT,
    message TEXT,
    timestamp TEXT,
    role TEXT,
    store TEXT,
    isRead INTEGER DEFAULT 0
  );

CREATE TABLE IF NOT EXISTS order_tracking (
    id TEXT PRIMARY KEY,
    orderId TEXT,
    status TEXT,
    timestamp TEXT,
    notes TEXT
  );

CREATE TABLE IF NOT EXISTS pos_audit_logs (
    id TEXT PRIMARY KEY,
    timestamp TEXT,
    action TEXT,
    userId TEXT,
    userName TEXT,
    details TEXT,
    store TEXT
  );

CREATE TABLE IF NOT EXISTS pos_coupons (
    id TEXT PRIMARY KEY,
    code TEXT,
    discountType TEXT, -- 'percent', 'fixed'
    discountValue REAL,
    minOrder REAL
  );

CREATE TABLE IF NOT EXISTS pos_customers (
    id TEXT PRIMARY KEY,
    name TEXT,
    phone TEXT,
    loyaltyPoints INTEGER DEFAULT 0
  , email TEXT, dob TEXT, anniversary TEXT, customerSince TEXT, preferences TEXT, specialRequirements TEXT, notes TEXT, store TEXT DEFAULT 'ADIT CAMPUS');

CREATE TABLE IF NOT EXISTS pos_kitchen_orders (
    id TEXT PRIMARY KEY,
    orderId TEXT,
    kotNumber TEXT,
    status TEXT, -- 'Pending', 'In Progress', 'Ready', 'Served'
    store TEXT,
    items TEXT -- JSON string array
  );

CREATE TABLE IF NOT EXISTS pos_modifiers (
    id TEXT PRIMARY KEY,
    name TEXT,
    price REAL
  );

CREATE TABLE IF NOT EXISTS pos_order_items (
    id TEXT PRIMARY KEY,
    orderId TEXT,
    productId TEXT,
    productName TEXT,
    quantity INTEGER,
    price REAL,
    modifiers TEXT, -- JSON string array
    instructions TEXT,
    kitchenStatus TEXT DEFAULT 'Pending',
    kitchenUpdatedAt TEXT
  );

CREATE TABLE IF NOT EXISTS pos_orders (
    id TEXT PRIMARY KEY,
    date TEXT,
    time TEXT,
    customerId TEXT,
    customerName TEXT,
    orderType TEXT,
    tableName TEXT,
    address TEXT,
    subtotal REAL,
    tax REAL,
    discount REAL,
    serviceCharge REAL,
    grandTotal REAL,
    paymentMethod TEXT,
    status TEXT,
    store TEXT,
    source TEXT DEFAULT 'pos',
    dToken TEXT,
    deliveryStatus TEXT,
    externalOrderId TEXT,
    estimatedPickupTime TEXT
  , customerPhone TEXT, utr TEXT, screenshot TEXT, paymentStatus TEXT DEFAULT 'Verified', adminNotes TEXT, bankName TEXT, upiId TEXT, inventorySyncStatus TEXT DEFAULT 'Pending', splitCashAmount REAL DEFAULT 0, splitUpiAmount REAL DEFAULT 0, tokenNumber INTEGER DEFAULT 0, settlementId TEXT);

CREATE TABLE IF NOT EXISTS pos_products (
    id TEXT PRIMARY KEY,
    name TEXT,
    category TEXT,
    price REAL,
    image TEXT,
    isVeg INTEGER,
    isPopular INTEGER,
    isFavorite INTEGER,
    stock INTEGER,
    ingredients TEXT -- JSON string
  , recipeId TEXT);

CREATE TABLE IF NOT EXISTS pos_stock_movement (
    id TEXT PRIMARY KEY,
    itemId TEXT,
    itemName TEXT,
    qty INTEGER,
    type TEXT, -- 'IN', 'OUT'
    reason TEXT,
    timestamp TEXT,
    store TEXT
  );

CREATE TABLE IF NOT EXISTS pos_tables (
    id TEXT PRIMARY KEY,
    name TEXT,
    status TEXT, -- 'Available', 'Occupied', 'Reserved'
    store TEXT
  );

CREATE TABLE IF NOT EXISTS product_sales (
    id TEXT PRIMARY KEY,
    store TEXT,
    date TEXT,
    recipeId TEXT,
    itemName TEXT,
    category TEXT,
    qty INTEGER,
    revenue REAL,
    image TEXT
  );

CREATE TABLE IF NOT EXISTS purchase_order_items (
    id TEXT PRIMARY KEY,
    orderId TEXT,
    productId TEXT,
    productName TEXT,
    quantity INTEGER,
    rate REAL,
    amount REAL,
    gst REAL,
    total REAL
  );

CREATE TABLE IF NOT EXISTS purchase_orders (
    id TEXT PRIMARY KEY,
    date TEXT,
    branchName TEXT,
    managerName TEXT,
    subtotal REAL,
    gst REAL,
    grandTotal REAL,
    paymentMethod TEXT,
    paymentStatus TEXT,
    orderStatus TEXT,
    expectedDeliveryDate TEXT,
    notes TEXT,
    transactionId TEXT
  , supplierId TEXT, internalRemarks TEXT, qrCodeData TEXT, telegramMessageId INTEGER, telegramChatId TEXT, approvedBy TEXT, approvedAt TEXT);

CREATE TABLE IF NOT EXISTS purchases (
    id TEXT PRIMARY KEY,
    itemId TEXT,
    itemName TEXT,
    qty INTEGER,
    unit TEXT,
    unitCost REAL,
    totalCost REAL,
    date TEXT,
    store TEXT,
    supplier TEXT
  );

CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY,
    name TEXT,
    portion TEXT,
    status TEXT,
    ingredients TEXT, -- JSON string
    rawCost REAL,
    retailPrice REAL
  , version INTEGER DEFAULT 1);

CREATE TABLE IF NOT EXISTS sales_returns (
    id TEXT PRIMARY KEY,
    order_ref TEXT NOT NULL,
    items TEXT NOT NULL,
    reason TEXT NOT NULL,
    refund_amount REAL NOT NULL,
    refunded_by TEXT NOT NULL,
    status TEXT NOT NULL,
    date TEXT NOT NULL,
    store TEXT NOT NULL
  );

CREATE TABLE IF NOT EXISTS sops (
    id TEXT PRIMARY KEY,
    title TEXT,
    dept TEXT,
    priority TEXT,
    freq TEXT,
    instructions TEXT,
    assignedTo TEXT,
    store TEXT,
    status TEXT,
    completionPct INTEGER,
    dueDate TEXT
  );

CREATE TABLE IF NOT EXISTS suppliers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    contactPerson TEXT,
    mobileNumber TEXT,
    whatsappNumber TEXT,
    email TEXT,
    gstNumber TEXT,
    address TEXT,
    paymentTerms TEXT,
    deliveryDays INTEGER,
    notes TEXT,
    status TEXT DEFAULT 'Active',
    isPreferred INTEGER DEFAULT 0
  );

CREATE TABLE IF NOT EXISTS training_certificates (
    id TEXT PRIMARY KEY,
    employeeId TEXT,
    employeeName TEXT,
    type TEXT,
    issueDate TEXT,
    certificateCode TEXT
  );

CREATE TABLE IF NOT EXISTS training_quiz_attempts (
    id TEXT PRIMARY KEY,
    employeeId TEXT,
    videoId TEXT,
    quizId TEXT,
    score REAL,
    passed INTEGER,
    timestamp TEXT,
    details TEXT
  );

CREATE TABLE IF NOT EXISTS training_quizzes (
    id TEXT PRIMARY KEY,
    videoId TEXT UNIQUE,
    questions TEXT
  );

CREATE TABLE IF NOT EXISTS training_video_progress (
    id TEXT PRIMARY KEY,
    employeeId TEXT,
    videoId TEXT,
    watchPercent REAL,
    timeWatched INTEGER,
    lastWatched TEXT,
    completed INTEGER,
    completionDate TEXT,
    UNIQUE(employeeId, videoId)
  );

CREATE TABLE IF NOT EXISTS training_videos (
    id TEXT PRIMARY KEY,
    title TEXT,
    category TEXT,
    description TEXT,
    videoData TEXT,
    uploadedBy TEXT,
    uploadDate TEXT
  );

CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    branch_id TEXT NOT NULL,
    type TEXT NOT NULL, -- 'income' | 'expense'
    category TEXT NOT NULL, -- 'Dine In', 'Take Away', 'Swiggy', 'Zomato', 'Salary', 'Rent', etc.
    amount REAL NOT NULL,
    date TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE IF NOT EXISTS wastage (
    id TEXT PRIMARY KEY,
    store TEXT,
    name TEXT,
    qty INTEGER,
    unit TEXT,
    reason TEXT,
    date TEXT,
    cost REAL,
    image TEXT,
    loggedBy TEXT
  );

CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id TEXT PRIMARY KEY,
    poId TEXT,
    type TEXT,
    recipientNumber TEXT,
    messageContent TEXT,
    status TEXT DEFAULT 'Pending Integration',
    timestamp TEXT,
    FOREIGN KEY (poId) REFERENCES purchase_orders(id) ON DELETE SET NULL
  );

CREATE INDEX IF NOT EXISTS idx_checklists_date_store ON checklists (date, store);

CREATE INDEX IF NOT EXISTS idx_eod_reports_date_store ON eod_reports (date, store);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (date);

CREATE INDEX IF NOT EXISTS idx_expenses_store_date ON expenses(store, date);

CREATE INDEX IF NOT EXISTS idx_inventory_store ON inventory (store);

CREATE INDEX IF NOT EXISTS idx_inventory_store_label ON inventory (store, label);

CREATE INDEX IF NOT EXISTS idx_order_items_orderId ON pos_order_items (orderId);

CREATE INDEX IF NOT EXISTS idx_orders_date_store ON pos_orders (date, store);

CREATE INDEX IF NOT EXISTS idx_orders_status ON pos_orders (status);

CREATE INDEX IF NOT EXISTS idx_pos_audit_logs_timestamp ON pos_audit_logs (timestamp);

CREATE INDEX IF NOT EXISTS idx_pos_kitchen_orders_orderId ON pos_kitchen_orders (orderId);

CREATE INDEX IF NOT EXISTS idx_pos_kitchen_orders_status ON pos_kitchen_orders (status);

CREATE INDEX IF NOT EXISTS idx_pos_order_items_orderId ON pos_order_items (orderId);

CREATE INDEX IF NOT EXISTS idx_pos_order_items_product ON pos_order_items (productName);

CREATE INDEX IF NOT EXISTS idx_pos_orders_date ON pos_orders (date);

CREATE INDEX IF NOT EXISTS idx_pos_orders_date_store ON pos_orders (date, store);

CREATE INDEX IF NOT EXISTS idx_pos_orders_status ON pos_orders (status);

CREATE INDEX IF NOT EXISTS idx_pos_orders_store_date ON pos_orders(store, date);

CREATE INDEX IF NOT EXISTS idx_pos_products_category ON pos_products (category);

CREATE INDEX IF NOT EXISTS idx_pos_stock_movement_timestamp ON pos_stock_movement (timestamp);

CREATE INDEX IF NOT EXISTS idx_product_sales_date ON product_sales (date);

CREATE INDEX IF NOT EXISTS idx_product_sales_date_store ON product_sales (date, store);

CREATE INDEX IF NOT EXISTS idx_sales_returns_store_date ON sales_returns(store, date);

CREATE INDEX IF NOT EXISTS idx_transactions_branch_date ON transactions(branch_id, date);
CREATE INDEX IF NOT EXISTS idx_pos_customers_store ON pos_customers(store);

CREATE TABLE IF NOT EXISTS webhook_replay_nonces (
  nonce_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  timestamp_sec INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_webhook_replay_nonces_expires ON webhook_replay_nonces(expires_at);

CREATE TABLE IF NOT EXISTS api_rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS table_reservations (
  id TEXT PRIMARY KEY,
  tableId TEXT,
  tableName TEXT NOT NULL,
  store TEXT NOT NULL,
  customerName TEXT NOT NULL,
  customerPhone TEXT NOT NULL,
  reservationTime TEXT NOT NULL,
  partySize INTEGER NOT NULL DEFAULT 2,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'Confirmed',
  alert15Sent INTEGER NOT NULL DEFAULT 0,
  alert15SentAt TEXT,
  createdBy TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_table_reservations_store_time ON table_reservations(store, reservationTime);
CREATE INDEX IF NOT EXISTS idx_table_reservations_status ON table_reservations(status, alert15Sent, reservationTime);
CREATE TRIGGER IF NOT EXISTS after_delete_expense
  AFTER DELETE ON expenses
  BEGIN
    DELETE FROM transactions WHERE id = 'exp-' || OLD.id;
  END;

CREATE TRIGGER IF NOT EXISTS after_delete_pos_order
  AFTER DELETE ON pos_orders
  BEGIN
    DELETE FROM transactions WHERE id = 'order-' || OLD.id;
  END;

CREATE TRIGGER IF NOT EXISTS after_delete_purchase
  AFTER DELETE ON purchases
  BEGIN
    DELETE FROM transactions WHERE id = 'pur-' || OLD.id;
  END;

CREATE TRIGGER IF NOT EXISTS after_delete_sales_return
  AFTER DELETE ON sales_returns
  BEGIN
    DELETE FROM transactions WHERE id = 'ret-' || OLD.id;
  END;

CREATE TRIGGER IF NOT EXISTS after_insert_expense
  AFTER INSERT ON expenses
  BEGIN
    INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date)
    VALUES ('exp-' || NEW.id, NEW.store, 'expense', NEW.category, NEW.amount, NEW.date);
  END;

CREATE TRIGGER IF NOT EXISTS after_insert_pos_order
  AFTER INSERT ON pos_orders
  BEGIN
    INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date)
    SELECT 'order-' || NEW.id, NEW.store, 'income', COALESCE(NEW.orderType, 'Dine In'), NEW.grandTotal, NEW.date
    WHERE COALESCE(NEW.status, '') NOT IN ('Cancelled', 'Deleted', 'Refunded', 'Active');
  END;

CREATE TRIGGER IF NOT EXISTS after_insert_purchase
  AFTER INSERT ON purchases
  BEGIN
    INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date)
    VALUES ('pur-' || NEW.id, NEW.store, 'expense', 'Packaging', NEW.totalCost, NEW.date);
  END;

CREATE TRIGGER IF NOT EXISTS after_insert_sales_return
  AFTER INSERT ON sales_returns
  BEGIN
    INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date)
    VALUES ('ret-' || NEW.id, NEW.store, 'expense', 'Sales Return', NEW.refund_amount, NEW.date);
  END;

CREATE TRIGGER IF NOT EXISTS after_update_expense
  AFTER UPDATE ON expenses
  BEGIN
    UPDATE transactions
    SET branch_id = NEW.store, category = NEW.category, amount = NEW.amount, date = NEW.date
    WHERE id = 'exp-' || OLD.id;
  END;

CREATE TRIGGER IF NOT EXISTS after_update_pos_order
  AFTER UPDATE ON pos_orders
  BEGIN
    DELETE FROM transactions WHERE id = 'order-' || OLD.id;
    INSERT OR REPLACE INTO transactions (id, branch_id, type, category, amount, date)
    SELECT 'order-' || NEW.id, NEW.store, 'income', COALESCE(NEW.orderType, 'Dine In'), NEW.grandTotal, NEW.date
    WHERE COALESCE(NEW.status, '') NOT IN ('Cancelled', 'Deleted', 'Refunded', 'Active');
  END;

CREATE TRIGGER IF NOT EXISTS after_update_purchase
  AFTER UPDATE ON purchases
  BEGIN
    UPDATE transactions
    SET branch_id = NEW.store, amount = NEW.totalCost, date = NEW.date
    WHERE id = 'pur-' || OLD.id;
  END;

CREATE TRIGGER IF NOT EXISTS after_update_sales_return
  AFTER UPDATE ON sales_returns
  BEGIN
    UPDATE transactions
    SET branch_id = NEW.store, amount = NEW.refund_amount, date = NEW.date
    WHERE id = 'ret-' || OLD.id;
  END;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_key TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  base_role_key TEXT NOT NULL DEFAULT 'cashier',
  description TEXT,
  panels_json TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 1,
  is_locked INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_base ON role_permissions(base_role_key);