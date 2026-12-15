-- AlterTable
ALTER TABLE "mock_exams" ADD COLUMN     "exam_year" INTEGER;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "discipline_selected_at" TIMESTAMPTZ(3),
ADD COLUMN     "discipline_switches_used" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "last_discipline_switch_at" TIMESTAMPTZ(3);
