export function playSlot({seat,landlord,previous,previousSeat}, option=false) {
  if (option) return null
  if (!previous?.type) return seat===landlord ? 'M10' : 'M12'
  // Changing seats can return control to the last player without a new lead.
  if (previousSeat===seat || previousSeat==null) return null
  if (seat===landlord) return 'M11'
  return previousSeat===landlord ? 'M13' : 'M14'
}

