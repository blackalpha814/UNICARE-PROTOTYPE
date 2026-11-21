// Scenario content.

export const SCENARIOS = [
  {
    id: "insurer-email",
    title: "New insurer remittance email",
    setup:
      "You receive an email that appears to come from a known insurer. It asks you to update remittance bank details today so delayed claims can be released.",
    choices: [
      {
        text: "Change the bank details because the email uses the insurer logo and mentions real claim numbers.",
        safe: false,
        feedback:
          "This creates a payment diversion risk. Logos and claim details can be copied from prior email threads or exposed documents."
      },
      {
        text: "Verify the request through the approved insurer contact record and require supervisor approval before any change.",
        safe: true,
        feedback:
          "Good response. High-impact billing changes need independent verification and approval evidence."
      },
      {
        text: "Reply to the email asking the sender to confirm their identity.",
        safe: false,
        feedback:
          "Replying inside the same thread may keep you talking to the attacker. Use a trusted channel outside the message."
      }
    ]
  },
  {
    id: "vip-record",
    title: "VIP patient invoice request",
    setup:
      "A colleague asks you to send a VIP patient's itemized bill to their personal email because the patient is waiting at reception.",
    choices: [
      {
        text: "Send it quickly because the colleague works in the hospital.",
        safe: false,
        feedback:
          "Internal pressure does not remove privacy requirements. Patient billing data must use approved channels."
      },
      {
        text: "Ask the colleague to use the approved patient billing portal or verified work email workflow.",
        safe: true,
        feedback:
          "Correct. The safest path protects patient data while still supporting the billing workflow."
      },
      {
        text: "Print the bill and leave it at reception for collection.",
        safe: false,
        feedback:
          "Printed billing records can be viewed or collected by the wrong person. Use controlled release procedures."
      }
    ]
  },
  {
    id: "refund-pressure",
    title: "Urgent refund pressure",
    setup:
      "A manager's account sends a chat message asking you to process a patient refund to a new mobile money number before the end of the day.",
    choices: [
      {
        text: "Process it because the request came from a manager account.",
        safe: false,
        feedback:
          "Compromised accounts are common. Refund routing changes need verification and approval records."
      },
      {
        text: "Call the manager using the staff directory and require the normal refund approval trail.",
        safe: true,
        feedback:
          "Strong choice. You verified outside the risky channel and preserved financial controls."
      },
      {
        text: "Ask the manager to send the number again in chat.",
        safe: false,
        feedback:
          "The same compromised account could answer. Use an approved independent channel."
      }
    ]
  }
];
