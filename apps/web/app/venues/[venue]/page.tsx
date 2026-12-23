import { BookingExperience } from "@/components/booking";

export default async function Venue({ params }: { params: Promise<{ venue: string }> }) {
  return <BookingExperience venueId={(await params).venue} />;
}
