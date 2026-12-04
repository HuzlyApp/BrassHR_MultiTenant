-- Source: Industry Master list Dec 2(in).csv and profession master list Dec 2(in).csv.
-- Industry mappings approved by the user; retain trades/professional app keys.
-- Additive seed: preserve existing starters, tenant copies, IDs, and references.
ALTER TABLE public.industry_catalog ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.profession_catalog
  ADD COLUMN IF NOT EXISTS license_requirement text,
  ADD COLUMN IF NOT EXISTS workflow_notes text,
  ADD COLUMN IF NOT EXISTS example_titles text[] NOT NULL DEFAULT '{}'::text[];

INSERT INTO public.industry_catalog
  (key, label, description, ai_vertical_key, sort_order, is_active, is_user_facing)
VALUES
  ('healthcare', 'Healthcare', 'Hospitals, clinics, medical offices, and outpatient care', 'healthcare', 10, true, true),
  ('home_care', 'Home Care / Home Health', 'In-home care, home health aides, and personal care services', 'home_care', 20, true, true),
  ('senior_care', 'Senior Care / Assisted Living', 'Assisted living, memory care, and senior living communities', 'healthcare', 40, true, true),
  ('hospitality', 'Hospitality / Food Service', 'Restaurants, cafes, hotels, catering, and food service', 'hospitality', 50, true, true),
  ('retail', 'Retail', 'Retail stores, convenience stores, and specialty retail', 'hospitality', 60, true, true),
  ('technology', 'Technology / IT', 'Software companies, IT services, and technology support', 'technology', 70, true, true),
  ('trades', 'Construction & Trades', 'Contractors, electricians, plumbers, HVAC, and construction trades', 'global', 80, true, true),
  ('home_services', 'Home & Field Services', 'Pest control, lawn care, landscaping, cleaning (residential), and similar field services', 'global', 85, true, true),
  ('cleaning', 'Cleaning & Janitorial', 'Commercial cleaning and janitorial services', 'warehouse', 90, true, true),
  ('childcare', 'Childcare / Education', 'Daycares, preschools, tutoring, and early education', 'childcare', 100, true, true),
  ('warehouse', 'Warehouse & Logistics', 'Warehousing, distribution centers, and fulfillment', 'warehouse', 120, true, true),
  ('transportation', 'Transportation', 'Delivery services, trucking, and logistics operations', 'warehouse', 130, true, true),
  ('professional', 'Professional Services', 'Accounting, consulting, and office-based professional firms', 'global', 140, true, true),
  ('beauty', 'Beauty / Salon / Spa', 'Salons, spas, barbershops, and beauty services', 'global', 150, true, true),
  ('fitness', 'Fitness / Wellness', 'Gyms, fitness studios, and personal training', 'hospitality', 160, true, true),
  ('manufacturing', 'Manufacturing', 'Light manufacturing and production operations', 'warehouse', 125, true, true),
  ('nonprofit', 'Nonprofit', 'Nonprofit and community organizations', 'global', 110, true, true),
  ('other', 'Other', 'Businesses that do not fit the categories above', 'global', 170, true, true)
ON CONFLICT (key) DO UPDATE SET
  label = EXCLUDED.label,
  description = EXCLUDED.description,
  ai_vertical_key = EXCLUDED.ai_vertical_key,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active,
  is_user_facing = EXCLUDED.is_user_facing;

INSERT INTO public.profession_catalog
  (key, industry_key, name, license_requirement, workflow_notes, example_titles, is_active)
VALUES
  ('nursing', 'healthcare', 'Nursing', 'Yes', 'License verification + background + often credentialing', ARRAY['RN', 'LPN', 'LVN', 'Travel Nurse']::text[], true),
  ('allied_health_licensed', 'healthcare', 'Allied Health (Licensed)', 'Yes', 'License or state cert required', ARRAY['CNA', 'Medical Assistant (some states)', 'Phlebotomist']::text[], true),
  ('allied_health', 'healthcare', 'Allied Health (Non-licensed)', 'No / Light', 'Basic background + training', ARRAY['Patient Care Tech', 'Medical Receptionist']::text[], true),
  ('home_care', 'home_care', 'Home Care', 'Yes (often)', 'Background + TB + sometimes license', ARRAY['HHA', 'PCA', 'Caregiver']::text[], true),
  ('senior_care', 'senior_care', 'Senior Care', 'Mixed', 'Often med tech or CNA-level', ARRAY['Medication Aide', 'Caregiver', 'Med Tech']::text[], true),
  ('pharmacy', 'healthcare', 'Pharmacy', 'Yes', 'Pharmacist or Pharmacy Tech license', ARRAY['Pharmacist', 'Pharmacy Tech']::text[], true),
  ('physical_therapy', 'healthcare', 'Physical Therapy', 'Yes', 'PT or PTA license', ARRAY['Physical Therapist', 'PTA']::text[], true),
  ('food_service', 'hospitality', 'Food Service', 'No (sometimes food handler)', 'Light compliance', ARRAY['Cook', 'Server', 'Bartender', 'Prep Cook']::text[], true),
  ('hotel_hospitality', 'hospitality', 'Hotel / Hospitality', 'No', 'Standard', ARRAY['Front Desk', 'Housekeeping', 'Guest Services']::text[], true),
  ('retail', 'retail', 'Retail', 'No', 'Standard', ARRAY['Cashier', 'Sales Associate', 'Stock']::text[], true),
  ('warehouse', 'warehouse', 'Warehouse', 'No (sometimes forklift)', 'Forklift cert optional', ARRAY['Warehouse Associate', 'Picker', 'Packer', 'Material Handler']::text[], true),
  ('driver', 'transportation', 'Driver', 'Yes', 'License + driving record', ARRAY['Delivery Driver', 'CDL Driver', 'Courier']::text[], true),
  ('cleaning', 'cleaning', 'Cleaning', 'No', 'Standard', ARRAY['Janitor', 'Cleaner', 'Housekeeper']::text[], true),
  ('it_support', 'technology', 'IT Support', 'No', 'Help desk / desktop only', ARRAY['Help Desk', 'Desktop Support', 'IT Technician']::text[], true),
  ('software_development', 'technology', 'Software Development', 'No', 'Distinct from IT Support', ARRAY['Software Engineer', 'Full Stack', 'Frontend', 'Backend', 'DevOps']::text[], true),
  ('engineering', 'professional', 'Engineering', 'Mixed', 'Non-software engineering roles', ARRAY['Mechanical Engineer', 'Electrical Engineer', 'Civil Engineer', 'Industrial Engineer', 'Project Engineer']::text[], true),
  ('office_admin', 'professional', 'Office / Admin', 'No', 'Standard', ARRAY['Receptionist', 'Admin Assistant', 'Coordinator']::text[], true),
  ('accounting', 'professional', 'Accounting', 'No (sometimes CPA)', 'Standard or light credential', ARRAY['Accountant', 'Bookkeeper']::text[], true),
  ('childcare', 'childcare', 'Childcare', 'Yes', 'Background + fingerprinting + cert', ARRAY['Teacher', 'Lead Teacher', 'Assistant Teacher']::text[], true),
  ('fitness', 'fitness', 'Fitness', 'Mixed', 'CPR + cert preferred', ARRAY['Personal Trainer', 'Group Instructor']::text[], true),
  ('beauty', 'beauty', 'Beauty', 'Yes', 'State license', ARRAY['Stylist', 'Barber', 'Esthetician']::text[], true),
  ('trades', 'trades', 'Trades', 'Yes', 'License verification', ARRAY['Electrician', 'Plumber', 'HVAC', 'Carpenter']::text[], true),
  ('general_staff', 'other', 'General Staff', 'No', 'Catch-all', ARRAY['Event Staff', 'General Labor', 'Temporary']::text[], true)
ON CONFLICT (key) DO UPDATE SET
  industry_key = EXCLUDED.industry_key,
  name = EXCLUDED.name,
  license_requirement = EXCLUDED.license_requirement,
  workflow_notes = EXCLUDED.workflow_notes,
  example_titles = EXCLUDED.example_titles,
  is_active = EXCLUDED.is_active;
