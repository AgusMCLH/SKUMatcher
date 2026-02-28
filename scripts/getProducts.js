const sql = require('mssql');
const fs = require('fs');

const config = {
  user: 'sa',
  password: 'National09',
  server: 'localhost',
  database: 'softrestaurant11',
  options: {
    instanceName: 'SoftRestaurant',
    trustServerCertificate: true,
    encrypt: false,
  },
};

// ⚠️ Aliases con [] en lugar de '' para evitar conflictos con el driver mssql
const query = `
  SELECT 
    p.idproducto, 
    p.descripcion        AS [Nombre producto], 
    g.descripcion        AS [descripcion grupo],
    pd.precio
  FROM productos p
  INNER JOIN productosdetalle pd ON p.idproducto = pd.idproducto
  INNER JOIN grupos g ON p.idgrupo = g.idgrupo
  WHERE pd.bloqueado = 0
  ORDER BY g.descripcion
`;

async function main() {
  let pool;
  try {
    console.log('Conectando a la base de datos...');
    pool = await sql.connect(config);

    console.log('Ejecutando query...');
    const result = await pool.request().query(query);

    const datos = result.recordset;

    const outputPath = './data/internal.json';
    fs.writeFileSync(outputPath, JSON.stringify(datos, null, 2), 'utf8');

    console.log(`✅ ${datos.length} registros encontrados.`);
    console.log(`📄 Resultado guardado en: ${outputPath}`);
    console.log(JSON.stringify(datos, null, 2));

  } catch (err) {
    console.error('❌ Error:', err.message);
    console.error(err);
    process.exit(1);
  } finally {
    if (pool) await pool.close();
  }
}

main();