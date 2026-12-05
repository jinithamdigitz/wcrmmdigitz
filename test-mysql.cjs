async function testConnection() {
  let connection;

  try {
    const { default: dotenv } = await import("dotenv");
    dotenv.config({ path: ".env.local" });
    const { default: mysql } = await import("mysql2/promise");
    connection = await mysql.createConnection({
      host: process.env.MYSQL_HOST || "127.0.0.1",
      port: Number(process.env.MYSQL_PORT || 3306),
      database: process.env.MYSQL_DATABASE || "wcrm",
      user: process.env.MYSQL_USER || "root",
      password: process.env.MYSQL_PASSWORD || "",
    });

    const [rows] = await connection.query(
      "SELECT DATABASE() AS database_name, VERSION() AS mysql_version"
    );

    console.log("MySQL connection successful!");
    console.log(rows[0]);
  } catch (error) {
    console.error("MySQL connection failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (connection) await connection.end();
  }
}

testConnection();