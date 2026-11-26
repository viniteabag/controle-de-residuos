# Controle CATRE V2

Controle de estoque por peso e por unidades, com cadastro de resíduos, entradas, saídas, importação de tickets e estorno. A V1 é a edição com Supabase. A V2 usa somente o localStorage do navegador.

## Publicação e login

1. Publique a pasta `public` pelo Netlify Drop ou conecte seu repositório. O `netlify.toml` configura a pasta publicada para o deploy pelo Git.
2. No painel do projeto no Netlify, abra **Project configuration → Identity** e habilite o serviço.
3. Em **Identity → Registration → Registration preferences**, escolha **Invite only**. Em Identity, envie um convite à conta que usará a plataforma.
4. Abra o convite, defina sua senha e acesse o painel. Teste login, recuperação e saída no endereço publicado do site, onde o Netlify Identity está ativo.

O login controla o acesso pela interface. O estoque e os PDFs são gravados no localStorage, associados ao endereço do site e ao perfil do navegador, e não à conta. Usuários autorizados no mesmo perfil veem o mesmo estoque. Use perfis separados para isolar os dados e evite perfis compartilhados. Limpar os dados do site apaga os registros e PDFs. Ao substituir a V2 anterior no mesmo endereço, os dados locais são mantidos.

## Tickets

Importe um PDF de uma página com texto selecionável e até 1 MB. A plataforma lê a pesagem, o produto e o peso líquido. Se o produto já estiver cadastrado em kg, usa esse cadastro. Se for novo e o ticket estiver válido, cria o resíduo em kg e lança a entrada. Produtos ambíguos ou com conflito de unidade ficam pendentes. A lista de documentos permite corrigir pendências, baixar o original e estornar lançamentos. O número da pesagem continua reservado após estorno para impedir duplicidade.

Os PDFs originais ocupam espaço no localStorage junto com o histórico. O limite total depende do navegador e pode ser atingido após poucos arquivos grandes. Ao atingir o limite, o lançamento é recusado e o saldo anterior é preservado.
