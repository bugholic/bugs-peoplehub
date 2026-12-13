-- Home-screen calendar consent: null = never asked, false = declined, true = opted in.
ALTER TABLE "Employee" ADD COLUMN "calendarOptIn" BOOLEAN;
