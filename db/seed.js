/**
 * Initial Library Seed Data (used on first launch or reset in local mode)
 */
(function (root) {
  'use strict';

  function getSeedData(defaults) {
    const policy = defaults || {
      loanPeriodDays: 14,
      overdueFineRate: 10,
      maxConcurrentLoans: 3,
      facultyLoanDays: 30,
    };

    return {
      kpis: {
        totalBooks: 12846,
        registeredMembers: 2486,
        booksBorrowedCount: 756,
        availableCount: 9512,
        overdueCount: 64,
        reservedCount: 128,
      },
      borrowedBooks: [
        {
          id: 'loan-1',
          title: 'Fundamentals of Information Systems',
          borrower: 'Dela Cruz, Maria Angelica',
          borrowed: 'May 20, 2025',
          due: 'Jun 03, 2025',
          status: 'Borrowed',
          coverIndex: 1,
        },
        {
          id: 'loan-2',
          title: 'Database Systems Concepts',
          borrower: 'Villanueva, John Paolo',
          borrowed: 'May 19, 2025',
          due: 'Jun 02, 2025',
          status: 'Borrowed',
          coverIndex: 2,
        },
        {
          id: 'loan-3',
          title: 'Discrete Mathematics with Applications',
          borrower: 'Reyes, Shane L.',
          borrowed: 'May 18, 2025',
          due: 'Jun 01, 2025',
          status: 'Overdue',
          coverIndex: 4,
        },
        {
          id: 'loan-4',
          title: 'The Psychology of Learning',
          borrower: 'Manlangit, Kyle Andrei',
          borrowed: 'May 17, 2025',
          due: 'May 31, 2025',
          status: 'Borrowed',
          coverIndex: 6,
        },
        {
          id: 'loan-5',
          title: 'Principles of Marketing',
          borrower: 'Torres, Patricia Mae',
          borrowed: 'May 16, 2025',
          due: 'May 30, 2025',
          status: 'Overdue',
          coverIndex: 8,
        },
      ],
      catalogTitles: [
        {
          id: 'book-1',
          title: 'Fundamentals of Information Systems',
          author: 'Ralph Stair & George Reynolds',
          isbn: '978-0-357-11241-0',
          category: 'Information Technology',
          copies: 14,
          available: 9,
          coverIndex: 1,
        },
        {
          id: 'book-2',
          title: 'Database Systems Concepts',
          author: 'Abraham Silberschatz',
          isbn: '978-0-07-802215-9',
          category: 'Computer Science',
          copies: 18,
          available: 11,
          coverIndex: 2,
        },
        {
          id: 'book-3',
          title: 'Discrete Mathematics with Applications',
          author: 'Susanna S. Epp',
          isbn: '978-1-337-69419-3',
          category: 'Mathematics',
          copies: 10,
          available: 4,
          coverIndex: 4,
        },
        {
          id: 'book-4',
          title: 'The Psychology of Learning',
          author: 'B.R. Hergenhahn',
          isbn: '978-0-13-489512-3',
          category: 'Education',
          copies: 8,
          available: 6,
          coverIndex: 6,
        },
        {
          id: 'book-5',
          title: 'Principles of Marketing',
          author: 'Philip Kotler & Gary Armstrong',
          isbn: '978-0-13-576659-0',
          category: 'Business',
          copies: 12,
          available: 7,
          coverIndex: 8,
        },
      ],
      memberList: [
        { id: 'mem-1', studentId: '2022-0104', name: 'Dela Cruz, Maria Angelica', dept: 'BSIT', activeLoans: 1, status: 'Active' },
        { id: 'mem-2', studentId: '2022-0189', name: 'Villanueva, John Paolo', dept: 'BSIT', activeLoans: 1, status: 'Active' },
        { id: 'mem-3', studentId: '2023-0042', name: 'Reyes, Shane L.', dept: 'BSBA', activeLoans: 1, status: 'Active' },
        { id: 'mem-4', studentId: '2021-0311', name: 'Manlangit, Kyle Andrei', dept: 'BSED', activeLoans: 1, status: 'Active' },
        { id: 'mem-5', studentId: '2023-0215', name: 'Torres, Patricia Mae', dept: 'BSBA', activeLoans: 1, status: 'Active' },
      ],
      reservations: [
        {
          id: 'res-1',
          title: 'Database Systems Concepts',
          requester: 'Bautista, Mark Lester',
          dept: 'BSIT',
          requestedDate: 'May 22, 2025',
          status: 'Ready for Pickup',
        },
        {
          id: 'res-2',
          title: 'Clean Code',
          requester: 'Navarro, Christine Joy',
          dept: 'BSIT',
          requestedDate: 'May 21, 2025',
          status: 'Pending',
        },
      ],
      notifications: [
        { id: 'notif-1', title: '64 overdue books', detail: 'Reminders queued for 12 students.', read: false, nav: 'Circulation', recordId: 'loan-3' },
        { id: 'notif-2', title: 'New reservation', detail: 'Database Systems Concepts requested.', read: false, nav: 'Reservations', recordId: 'res-1' },
        { id: 'notif-3', title: '245 new titles added', detail: 'Catalog updated for this month.', read: false, nav: 'Books', recordId: 'book-1' },
      ],
      circulationDatasets: {
        thisMonth: [
          { week: 'Wk 1', value: 260 },
          { week: 'Wk 2', value: 605 },
          { week: 'Wk 3', value: 715 },
          { week: 'Wk 4', value: 910 },
          { week: 'Wk 5', value: 680 },
        ],
        lastMonth: [
          { week: 'Wk 1', value: 210 },
          { week: 'Wk 2', value: 490 },
          { week: 'Wk 3', value: 640 },
          { week: 'Wk 4', value: 780 },
          { week: 'Wk 5', value: 615 },
        ],
        thisSemester: [
          { week: 'Wk 1', value: 340 },
          { week: 'Wk 2', value: 680 },
          { week: 'Wk 3', value: 820 },
          { week: 'Wk 4', value: 950 },
          { week: 'Wk 5', value: 790 },
        ],
      },
      academicCalendar: [
        { title: 'Start of Enrollment', detail: '1st Semester', dateRange: 'May 26 – Jun 20' },
        { title: 'Classes Begin', detail: 'Library extended hours', dateRange: 'Jun 23, 2025' },
        { title: 'Midterm Examinations', detail: 'Quiet study period', dateRange: 'Aug 15 – 21' },
        { title: 'Final Examinations', detail: 'Clearance week follows', dateRange: 'Oct 27 – Nov 2' },
        { title: 'Deadline of Grades', detail: 'End of semester clearance', dateRange: 'Nov 7, 2025' },
      ],
      nextMemberSeq: 312,
      nextReceiptSeq: 6,
      settings: {
        loanPeriodDays: policy.loanPeriodDays,
        overdueFineRate: policy.overdueFineRate,
        maxConcurrentLoans: policy.maxConcurrentLoans,
        facultyLoanDays: policy.facultyLoanDays,
        activeExamPeriod: policy.activeExamPeriod || 'Midterm',
      },
    };
  }

  function getEmptyData(defaults) {
    const policy = defaults || {
      loanPeriodDays: 14,
      overdueFineRate: 10,
      maxConcurrentLoans: 3,
      facultyLoanDays: 30,
    };

    return {
      kpis: {
        totalBooks: 0,
        registeredMembers: 0,
        booksBorrowedCount: 0,
        availableCount: 0,
        overdueCount: 0,
        reservedCount: 0,
      },
      borrowedBooks: [],
      catalogTitles: [],
      memberList: [],
      reservations: [],
      notifications: [],
      circulationDatasets: {
        thisMonth: [
          { week: 'Wk 1', value: 0 },
          { week: 'Wk 2', value: 0 },
          { week: 'Wk 3', value: 0 },
          { week: 'Wk 4', value: 0 },
          { week: 'Wk 5', value: 0 },
        ],
        lastMonth: [
          { week: 'Wk 1', value: 0 },
          { week: 'Wk 2', value: 0 },
          { week: 'Wk 3', value: 0 },
          { week: 'Wk 4', value: 0 },
          { week: 'Wk 5', value: 0 },
        ],
        thisSemester: [
          { week: 'Wk 1', value: 0 },
          { week: 'Wk 2', value: 0 },
          { week: 'Wk 3', value: 0 },
          { week: 'Wk 4', value: 0 },
          { week: 'Wk 5', value: 0 },
        ],
      },
      academicCalendar: [
        { title: 'Start of Enrollment', detail: '1st Semester', dateRange: 'May 26 – Jun 20' },
        { title: 'Classes Begin', detail: 'Library extended hours', dateRange: 'Jun 23, 2025' },
        { title: 'Midterm Examinations', detail: 'Quiet study period', dateRange: 'Aug 15 – 21' },
        { title: 'Final Examinations', detail: 'Clearance week follows', dateRange: 'Oct 27 – Nov 2' },
        { title: 'Deadline of Grades', detail: 'End of semester clearance', dateRange: 'Nov 7, 2025' },
      ],
      nextMemberSeq: 1,
      nextReceiptSeq: 1,
      settings: {
        loanPeriodDays: policy.loanPeriodDays,
        overdueFineRate: policy.overdueFineRate,
        maxConcurrentLoans: policy.maxConcurrentLoans,
        facultyLoanDays: policy.facultyLoanDays,
        activeExamPeriod: policy.activeExamPeriod || 'Midterm',
      },
    };
  }

  root.ACLCLibrary = root.ACLCLibrary || {};
  root.ACLCLibrary.seed = { getSeedData, getEmptyData };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { getSeedData, getEmptyData };
  }
})(typeof window !== 'undefined' ? window : globalThis);
