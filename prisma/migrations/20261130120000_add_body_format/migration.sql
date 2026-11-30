-- CreateEnum
CREATE TYPE "BodyFormat" AS ENUM ('PLAIN', 'HTML');

-- AlterTable
ALTER TABLE "InformationVersion" ADD COLUMN     "bodyFormat" "BodyFormat" NOT NULL DEFAULT 'PLAIN';
