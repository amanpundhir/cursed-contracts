// Short fixed contract used by the e2e tests. The mock LLM fixture
// (analyze-mock.json) quotes VALID_CLAUSE word for word.
// Keep both files in sync.

export const VALID_CLAUSE =
  "This agreement renews automatically each year unless you cancel in writing ninety days before the renewal date.";

export const CONTRACT_TEXT = `SAMPLE GYM MEMBERSHIP AGREEMENT

1. Membership. The member may use the facilities during opening hours.

2. Renewal. ${VALID_CLAUSE}

3. Fees. The monthly fee is due on the first day of each month.
`;
