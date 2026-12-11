CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`name` text NOT NULL,
	`whatsapp` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `customers_store_idx` ON `customers` (`store_id`,`deleted_at`);--> statement-breakpoint
CREATE TABLE `kasbon_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`store_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`kind` text NOT NULL,
	`amount_idr` integer NOT NULL,
	`sale_id` text,
	`method` text,
	`shift_id` text,
	`note` text,
	`actor_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `kasbon_entries_customer_idx` ON `kasbon_entries` (`customer_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `kasbon_entries_store_idx` ON `kasbon_entries` (`store_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `kasbon_entries_sale_idx` ON `kasbon_entries` (`sale_id`);--> statement-breakpoint
ALTER TABLE `sales` ADD `customer_id` text REFERENCES customers(id);--> statement-breakpoint
ALTER TABLE `sales` ADD `voided_at` integer;--> statement-breakpoint
ALTER TABLE `sales` ADD `void_reason` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `voided_by` text REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `sales` ADD `void_approved_by` text REFERENCES users(id);