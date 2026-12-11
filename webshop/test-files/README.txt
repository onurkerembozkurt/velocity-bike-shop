TEST FILES - Lab 2 test scenarios
=================================
Every folder is one scenario: open its SCENARIO.txt, follow the steps
and compare with the expected result. Every file here was tested.

Start first: start-local.cmd (Mini-ERP + web shop)
  Web shop          http://localhost:5173 > Log in > demo "Administrator"
  Supplier portal   http://localhost:3200 > demo suppliers,
                    password of every demo supplier: supplier123
  Supplier FTP      ftp://localhost:2121 (same logins)

A  ADMIN - Lab 2 file transfer ERP -> shop (Admin > File transfer)
   A1-valid-imports            3 files  ERP export, Fiori .xlsx, ";" CSV
                                        -> imported (new product, price,
                                        stock)
   A2-wrong-or-broken-file     3 files  HTML page, .txt, cut-off .xlsx
                                        -> rejected / refused
   A3-missing-or-invalid-data  4 files  missing column, bad values,
                                        duplicate, empty -> rejected
   A4-inbox-naming-rules       4 files  wrong name, other ERP, outdated,
                                        future, duplicate -> rejected
   A5-interrupted-transfer     1 file   .part is ignored until complete
   A6-erp-not-reachable        -        ERP down: logged once, the shop
                                        keeps selling

B  SUPPLIERS - extension (SupplyLink portal and FTP)
   B1-valid-every-format       6 files  CSV, JSON, XML, XLSX, TSV, NDJSON
                                        -> applied (written into the ERP)
   B2-broken-file              2 files  cut-off XML, HTML page -> rejected
   B3-invalid-data             4 files  USD, no product ID, bad values
                                        -> rejected
   B4-erp-not-reachable        1 file   waiting -> retried every 30 s
                                        -> applied
   B5-ftp-upload               1 file   delivery by FTP, acknowledgement
                                        in /outbox

LAB 2 REQUIREMENT -> SCENARIO
   1  Shop import: new products, prices, stock        A1, B1
   2  Transfer process: export from the ERP, import,
      naming, storage location, frequency             A1, A4
   3  Error handling: invalid formats                 A2, B2
                      missing fields / bad values     A3, B3
                      failed transfers                A5, A6, B4

RULES IN SHORT
   File name   products_<source>_<YYYYMMDDTHHMMSSZ>.<csv|xlsx>
               source = ERP connector id (local, btp) or "upload",
               time in UTC
   Folders     server\transfer\inbox -> processed\ or error\
               (rejected files get a <file>.error.txt report)
   Frequency   ERP export every 60 s (only if the ERP data changed),
               inbox every 10 s, or by hand ("Export from ERP now",
               "Import inbox now", "Upload file...")
   All or nothing: a rejected file changes nothing.

BACK TO NORMAL AFTER TESTING
   Admin > File transfer > "API (live)"
   Admin > Suppliers > "Write supplier data to" > Active connector
