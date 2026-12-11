CREATE TABLE `cash_movements` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`shift_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount_idr` integer NOT NULL,
	`note` text NOT NULL,
	`actor_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cash_movements_shift_idx` ON `cash_movements` (`shift_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`store_id` text NOT NULL,
	`shift_id` text NOT NULL,
	`method` text NOT NULL,
	`amount_idr` integer NOT NULL,
	`tendered_idr` integer,
	`change_idr` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `payments_sale_idx` ON `payments` (`sale_id`);--> statement-breakpoint
CREATE INDEX `payments_shift_method_idx` ON `payments` (`shift_id`,`method`);--> statement-breakpoint
CREATE TABLE `receipt_counters` (
	`store_id` text NOT NULL,
	`receipt_date` text NOT NULL,
	`last_seq` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`store_id`, `receipt_date`),
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `sale_items` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`store_id` text NOT NULL,
	`product_id` text NOT NULL,
	`product_name` text NOT NULL,
	`qty` integer NOT NULL,
	`price_idr` integer NOT NULL,
	`cost_idr` integer DEFAULT 0 NOT NULL,
	`line_total_idr` integer NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `sale_items_sale_idx` ON `sale_items` (`sale_id`);--> statement-breakpoint
CREATE TABLE `sales` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`shift_id` text NOT NULL,
	`cashier_id` text NOT NULL,
	`client_txn_id` text NOT NULL,
	`receipt_no` text NOT NULL,
	`receipt_date` text NOT NULL,
	`subtotal_idr` integer NOT NULL,
	`discount_idr` integer DEFAULT 0 NOT NULL,
	`total_idr` integer NOT NULL,
	`discount_approved_by` text,
	`status` text DEFAULT 'completed' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cashier_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`discount_approved_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_store_client_txn_unique` ON `sales` (`store_id`,`client_txn_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sales_store_receipt_unique` ON `sales` (`store_id`,`receipt_no`);--> statement-breakpoint
CREATE INDEX `sales_store_created_idx` ON `sales` (`store_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `sales_shift_idx` ON `sales` (`shift_id`);--> statement-breakpoint
CREATE INDEX `sales_cashier_idx` ON `sales` (`cashier_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `shifts` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`cashier_id` text NOT NULL,
	`opening_cash_idr` integer NOT NULL,
	`expected_cash_idr` integer,
	`counted_cash_idr` integer,
	`variance_idr` integer,
	`denominations_json` text,
	`status` text DEFAULT 'open' NOT NULL,
	`opened_at` integer NOT NULL,
	`closed_at` integer,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cashier_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shifts_one_open_per_cashier` ON `shifts` (`cashier_id`) WHERE "shifts"."status" = 'open';--> statement-breakpoint
CREATE INDEX `shifts_store_status_idx` ON `shifts` (`store_id`,`status`);--> statement-breakpoint
ALTER TABLE `stores` ADD `cashier_discount_limit_idr` integer DEFAULT 5000 NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `qris_photo_key` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_products` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`category_id` text,
	`name` text NOT NULL,
	`name_normalized` text NOT NULL,
	`price_idr` integer NOT NULL,
	`cost_idr` integer DEFAULT 0 NOT NULL,
	`stock` integer DEFAULT 0 NOT NULL,
	`low_stock_threshold` integer DEFAULT 5 NOT NULL,
	`barcode` text,
	`photo_key` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "products_stock_nonnegative" CHECK("__new_products"."stock" >= 0)
);
--> statement-breakpoint
INSERT INTO `__new_products`("id", "store_id", "category_id", "name", "name_normalized", "price_idr", "cost_idr", "stock", "low_stock_threshold", "barcode", "photo_key", "created_at", "updated_at", "deleted_at") SELECT "id", "store_id", "category_id", "name", "name_normalized", "price_idr", "cost_idr", "stock", "low_stock_threshold", "barcode", "photo_key", "created_at", "updated_at", "deleted_at" FROM `products`;--> statement-breakpoint
DROP TABLE `products`;--> statement-breakpoint
ALTER TABLE `__new_products` RENAME TO `products`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `products_store_idx` ON `products` (`store_id`,`deleted_at`);--> statement-breakpoint
CREATE INDEX `products_store_category_idx` ON `products` (`store_id`,`category_id`);--> statement-breakpoint
CREATE INDEX `products_store_barcode_idx` ON `products` (`store_id`,`barcode`);