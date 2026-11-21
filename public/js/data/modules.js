// Training module.

export const TRAINING_MODULES = [
  {
    id: "phishing",
    title: "Billing Phishing Defense",
    time: "18 min",
    risk: "High",
    summary:
      "Recognize messages that try to redirect claim payments, steal billing logins, or rush staff into unsafe decisions.",
    objectives: [
      "Spot the warning signs of a suspicious billing email.",
      "Verify a payment change request using an approved channel.",
      "Report a suspected phishing message quickly."
    ],
    lessons: [
      "Verify payment change requests through an approved phone number or internal ticket, never through the email thread.",
      "Treat urgent claims, refund, supplier, and insurer messages as high-risk when they include new links or attachments.",
      "Report suspected phishing before opening files so the security team can protect other billing staff."
    ]
  },
  {
    id: "billing-change",
    title: "Unauthorized Billing Change Control",
    time: "22 min",
    risk: "High",
    summary:
      "Practice safe approval steps before changing patient account details, payer information, invoice status, or refund routing.",
    objectives: [
      "Explain why bank and payer changes need two people.",
      "Record who requested, checked and approved a change.",
      "Recognise pressure that tries to skip the normal process."
    ],
    lessons: [
      "Use two-person approval for bank, payer, refund, and high-value invoice changes.",
      "Record the business reason, requester identity, evidence checked, and approver before saving changes.",
      "Pause and escalate when a request bypasses normal workflow, uses personal email, or pressures for secrecy."
    ]
  },
  {
    id: "patient-data",
    title: "Patient Billing Data Protection",
    time: "20 min",
    risk: "Medium",
    summary:
      "Protect patient identifiers, invoices, insurance records, and payment histories while completing daily billing tasks.",
    objectives: [
      "Share only the minimum information a task needs.",
      "Choose approved systems for billing documents.",
      "Protect screens and exports on shared workstations."
    ],
    lessons: [
      "Share only the minimum patient and billing information needed for the task.",
      "Use approved systems for billing documents instead of personal email, chat apps, or unmanaged storage.",
      "Lock screens, verify recipients, and remove unneeded exports from shared workstations."
    ]
  },
  {
    id: "incident-response",
    title: "Fast Incident Reporting",
    time: "14 min",
    risk: "Medium",
    summary:
      "Learn what to report, how quickly to report it, and what details help contain billing-related cyber incidents.",
    objectives: [
      "Know which events should be reported.",
      "Give the details that help the team respond.",
      "Keep evidence safe and use the official reporting channel."
    ],
    lessons: [
      "Report suspicious emails, wrong-recipient disclosures, unexpected account changes, and lost billing documents.",
      "Include what happened, when it happened, systems involved, and whether patient or payment data may be affected.",
      "Do not delete evidence or confront suspected insiders; preserve details and escalate through the official channel."
    ]
  },
  {
    id: "password-security",
    title: "Password Security and Account Protection",
    time: "12 min",
    risk: "Medium",
    summary: "Keep billing system accounts safe with strong, private passwords and safe sign-in habits.",
    objectives: [
      "Explain why billing logins are never shared.",
      "Create a strong password that is easy to remember.",
      "Know what to do if someone else may have used your account."
    ],
    lessons: [
      "Use your own account for every billing task so actions can be traced to you.",
      "Choose a long passphrase and never reuse it on other websites.",
      "Turn on multi-factor sign-in wherever the billing system offers it.",
      "Report a lost device or an unexpected sign-in alert straight away."
    ],
    questions: [
      {
        q: "A colleague asks to borrow your billing login because theirs is not working. What is the best response?",
        options: ["Share it just this once.", "Ask them to contact IT to fix their own account.", "Write it down for them."],
        answer: 1,
        explanation: "Shared logins hide who did what. IT can usually restore their own access quickly."
      },
      {
        q: "Which password is the strongest choice?",
        options: ["Password123", "Your name and birth year", "A long passphrase of several unrelated words"],
        answer: 2,
        explanation: "Length matters most. A passphrase of unrelated words is hard to guess and easy to remember."
      }
    ]
  },
  {
    id: "access-control",
    title: "Access Control and Appropriate Staff Permissions",
    time: "15 min",
    risk: "Medium",
    summary: "Make sure each person can reach only the billing information and actions their role needs.",
    objectives: [
      "Describe what minimum necessary access means.",
      "Recognise when a permission does not match a job role.",
      "Know how to report access that seems too broad."
    ],
    lessons: [
      "Request access through the approved process, with your manager's approval.",
      "Open only the records you need for the task in front of you.",
      "Tell your manager when your role changes so old permissions can be removed.",
      "Report access you did not expect to have, even if it seems harmless."
    ],
    questions: [
      {
        q: "You move from cashier to medical records. What should happen to your old billing permissions?",
        options: ["Keep them in case they are useful.", "They should be reviewed and removed if no longer needed.", "Pass them on to your replacement."],
        answer: 1,
        explanation: "Permissions that are no longer needed make mistakes and misuse more likely."
      },
      {
        q: "You notice you can open patient files that have nothing to do with your job. What is the best step?",
        options: ["Open a few to see how it works.", "Tell your manager or IT so the access can be corrected.", "Ignore it because the system allowed it."],
        answer: 1,
        explanation: "Reporting broad access lets the team fix it before anyone misuses it."
      }
    ]
  },
  {
    id: "secure-workstations",
    title: "Secure Workstations and Remote Billing",
    time: "16 min",
    risk: "Medium",
    summary: "Keep billing work protected when using shared computers, laptops, remote access, and video calls.",
    objectives: [
      "Secure a workstation before leaving it unattended.",
      "Use approved remote-access and collaboration tools.",
      "Recognise unsafe networks, devices, and screen-sharing habits."
    ],
    lessons: [
      "Lock your screen whenever you step away and keep printed invoices and notes out of public view.",
      "Use only approved remote-access tools and managed devices for patient billing work.",
      "Avoid discussing patient or payment details in public places, shared calls, or unverified meeting links.",
      "Report a lost device, suspicious pop-up, or unexpected remote-access prompt immediately."
    ],
    questions: [
      {
        q: "You need to work remotely on a billing task. Which option is safest?",
        options: ["Use a personal laptop over any available public Wi-Fi.", "Use an approved managed device and the organisation's secure remote-access service.", "Email the billing export to your personal account first."],
        answer: 1,
        explanation: "Managed devices and approved remote access provide the controls needed to protect billing data."
      },
      {
        q: "What should you do before leaving a shared workstation?",
        options: ["Leave the screen open because you will be back soon.", "Lock the screen and secure any printed billing information.", "Ask a nearby colleague to watch the screen."],
        answer: 1,
        explanation: "Locking the screen and securing papers prevents unauthorised viewing."
      }
    ]
  },
  {
    id: "payment-device-safety",
    title: "Payment Device and Mobile Money Safety",
    time: "17 min",
    risk: "High",
    summary: "Prevent fraud when accepting card, mobile money, and electronic payments for patient accounts.",
    objectives: [
      "Check payment instructions before confirming a transaction.",
      "Protect card, till, and mobile money credentials.",
      "Recognise altered payment devices and suspicious refund requests."
    ],
    lessons: [
      "Use only approved payment terminals, tills, and mobile money accounts assigned to the organisation.",
      "Never disclose a till PIN, one-time code, card security code, or personal mobile money PIN.",
      "Check the recipient, amount, and reference before confirming a payment or refund.",
      "Report a missing or modified terminal, duplicate receipt, reversed payment, or unexpected refund request."
    ],
    questions: [
      {
        q: "A caller asks for the one-time code sent to the billing phone so they can complete a refund. What should you do?",
        options: ["Share it if they know the patient's name.", "Refuse to share it and verify the refund through the approved workflow.", "Read it back only if the caller sounds like finance staff."],
        answer: 1,
        explanation: "One-time codes authorise transactions and must never be disclosed by phone or chat."
      },
      {
        q: "A payment terminal looks different from yesterday and has a new sticker over the card reader. What is the safest action?",
        options: ["Continue using it if payments are urgent.", "Stop using it, preserve the device, and report it to the approved support or security team.", "Remove the sticker and keep using the terminal."],
        answer: 1,
        explanation: "Unexpected device changes may indicate tampering and should be investigated before use."
      }
    ]
  }
];
